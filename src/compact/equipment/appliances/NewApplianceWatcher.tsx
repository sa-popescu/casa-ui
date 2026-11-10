import { useEffect } from 'react';
import { setNewApplianceNotices } from '../../../components/homeAttention/newApplianceNotices';
import { useNewApplianceAttention } from './newAppliances';

type Props = Parameters<typeof useNewApplianceAttention>[0];

/**
 * Watches for new appliances while an administrator has Casa UI open, and
 * leaves the notices where the Activity inbox reads them. It draws nothing;
 * the shell loads it apart, after the first page.
 */
export default function NewApplianceWatcher(props: Props) {
  const notices = useNewApplianceAttention(props);
  useEffect(() => {
    setNewApplianceNotices(notices);
  }, [notices]);
  useEffect(() => () => setNewApplianceNotices([]), []);
  return null;
}
