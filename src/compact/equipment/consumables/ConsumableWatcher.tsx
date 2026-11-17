import { useEffect } from 'react';
import { setConsumableNotices } from '../../../components/homeAttention/consumableNotices';
import { useDueConsumableAttention } from './dueConsumables';

type Props = Parameters<typeof useDueConsumableAttention>[0];

/**
 * Watches for consumables that are due while Casa UI is open, and leaves the
 * notices where the Activity inbox reads them. It draws nothing; the shell
 * loads it apart, after the first page.
 */
export default function ConsumableWatcher(props: Props) {
  const notices = useDueConsumableAttention(props);
  useEffect(() => {
    setConsumableNotices(notices);
  }, [notices]);
  useEffect(() => () => setConsumableNotices([]), []);
  return null;
}
