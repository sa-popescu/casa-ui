"""Taking one automation out of a YAML file, as text.

Home Assistant changes only automations.yaml from its interface. An automation
kept in a package or another YAML file is moved there by
``automation_move.py``: written into automations.yaml, then taken out of its
own file here. Only the lines of that one list item go; every other line,
comment and blank line of the file stays as it was, which a load and a dump of
the whole file would not keep.

This module imports no Home Assistant code. It works on the text and the line
Home Assistant's loader recorded for the item (``__line__``, 1-based, the line
of the item's first key). What it cannot cut with certainty it refuses
(``CutRefused``), and the caller checks every cut by loading both versions of
the file and comparing them.
"""

from __future__ import annotations

from dataclasses import dataclass
import re

# A list item whose mapping starts on the dash's line: "  - alias: x".
_DASH_WITH_CONTENT = re.compile(r"^(?P<indent> *)-(?P<gap> +)\S")
# A dash alone on its line, the mapping below it: "  -" or "  -  # note".
_DASH_ALONE = re.compile(r"^(?P<indent> *)-\s*(?:#.*)?$")
# A key with nothing after it, the list below it: "automation:" or
# "automation manual:  # note".
_KEY_WITHOUT_VALUE = re.compile(r"^(?P<head> *[^\s#][^#]*?:)(?P<tail>\s*(?:#.*)?)$")
# YAML tags Home Assistant resolves while loading. The automation's config is
# written into automations.yaml as loaded, so a secret would be written out in
# clear and an include would be copied instead of kept: those items stay where
# they are.
_TAG = re.compile(r"(?:^|[\s\[{,:-])!(?:secret|include\w*|env_var|input)\b")


class CutRefused(ValueError):
    """The item cannot be taken out of the text with certainty."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Cut:
    """The file without the item, and the item's own lines."""

    text: str
    block: str
    first_line: int
    last_line: int


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def _is_blank_or_comment(line: str) -> bool:
    stripped = line.strip()
    return not stripped or stripped.startswith("#")


def _line_ending(lines: list[str]) -> str:
    for line in lines:
        if line.endswith("\r\n"):
            return "\r\n"
        if line.endswith("\n"):
            return "\n"
    return "\n"


def has_resolved_tags(block: str) -> bool:
    """Whether the item uses a tag that loading replaces (!secret, !include...)."""
    for line in block.splitlines():
        content = line.split(" #", 1)[0] if not line.lstrip().startswith("#") else ""
        if _TAG.search(content):
            return True
    return False


def cut_list_item(text: str, line: int) -> Cut:
    """Take out the list item whose mapping starts on ``line``.

    Refuses ("layout") when the line is not the first key of a block-style list
    item: a flow list ("[...]"), a mapping that is not in a list, a line out of
    range. When the item was the last one of its list, the list is written as
    ``[]`` so the key keeps a list and the file keeps loading the same way.
    """
    if "\t" in text:
        # Tabs cannot indent YAML, but they make the columns below unreliable.
        raise CutRefused("layout")
    lines = text.splitlines(keepends=True)
    index = line - 1
    if index < 0 or index >= len(lines):
        raise CutRefused("layout")

    first = lines[index].rstrip("\r\n")
    match = _DASH_WITH_CONTENT.match(first)
    if match:
        start = index
        dash_indent = len(match.group("indent"))
    else:
        # The dash may stand alone above the first key.
        key_indent = _indent(first)
        start = index - 1
        while start >= 0 and not lines[start].strip():
            start -= 1
        above = lines[start].rstrip("\r\n") if start >= 0 else ""
        alone = _DASH_ALONE.match(above)
        if not alone or len(alone.group("indent")) >= key_indent:
            raise CutRefused("layout")
        dash_indent = len(alone.group("indent"))

    end = start + 1
    while end < len(lines):
        current = lines[end]
        if current.strip() and _indent(current) <= dash_indent:
            break
        end += 1
    # Blank lines and comments at the end belong to what follows.
    while end > start + 1 and _is_blank_or_comment(lines[end - 1]):
        end -= 1

    block = "".join(lines[start:end])
    remaining = lines[:start] + lines[end:]

    # Was it the last item of its list? Look for another item at the same
    # column, up to the line that holds the list (a key, or the file's start).
    def is_sibling(candidate: str) -> bool:
        found = _DASH_WITH_CONTENT.match(candidate.rstrip("\r\n")) or _DASH_ALONE.match(candidate.rstrip("\r\n"))
        return bool(found) and len(found.group("indent")) == dash_indent

    def list_owner_and_siblings() -> tuple[int | None, bool]:
        position = start - 1
        while position >= 0:
            candidate = remaining[position]
            if _is_blank_or_comment(candidate):
                position -= 1
                continue
            if is_sibling(candidate):
                return None, True
            if _indent(candidate) < dash_indent or (
                _indent(candidate) == dash_indent and _KEY_WITHOUT_VALUE.match(candidate.rstrip("\r\n"))
            ):
                return position, False
            # Deeper lines of an earlier item.
            position -= 1
        return None, False

    owner, sibling_above = list_owner_and_siblings()
    sibling_below = False
    position = start
    while position < len(remaining):
        candidate = remaining[position]
        if _is_blank_or_comment(candidate):
            position += 1
            continue
        sibling_below = is_sibling(candidate)
        break

    if not sibling_above and not sibling_below:
        newline = _line_ending(lines)
        if owner is not None:
            owner_line = remaining[owner]
            ending = owner_line[len(owner_line.rstrip("\r\n")) :] or newline
            key = _KEY_WITHOUT_VALUE.match(owner_line.rstrip("\r\n"))
            if not key:
                raise CutRefused("layout")
            remaining[owner] = f"{key.group('head')} []{key.group('tail')}{ending}"
        elif all(_is_blank_or_comment(rest) for rest in remaining):
            # A file that was only this list (an !include_dir_merge_list file).
            remaining.append(f"[]{newline}")
        else:
            raise CutRefused("layout")

    return Cut(text="".join(remaining), block=block, first_line=start + 1, last_line=end)
