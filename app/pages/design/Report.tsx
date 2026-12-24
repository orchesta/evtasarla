import { useState } from 'preact/hooks';
import { ApiError } from '../../api/client.ts';
import { REPORT_REASONS, type ReportReason } from '../../api/types.ts';
import { t } from '../../i18n/index.ts';
import { api, errorText } from '../../state/api.ts';
import { Button } from '../../ui/Button.tsx';
import { Sheet } from '../../ui/Sheet.tsx';
import { toast } from '../../ui/toast.ts';

export function Report({ id }: { id: string }) {
  const [open, setOpen] = useState(false),
    [reason, setReason] = useState<ReportReason | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const send = async (e: Event) => {
    e.preventDefault();
    if (!reason || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.report(id, reason);
      setOpen(false);
      toast(t('report.thanks'));
    } catch (x) {
      setError(t('report.error') + (x instanceof ApiError ? ' ' + errorText(x.code) : ''));
    }
    setBusy(false);
  };
  return (
    <>
      <Button variant="quiet" icon="flag" class="ds-report" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t('report.button')}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('report.title')}>
        <form class="ds-reasons" onSubmit={send}>
          <fieldset>
            <legend class="visually-hidden">{t('report.title')}</legend>
            {REPORT_REASONS.map(r => (
              <label key={r} class="ui-check">
                <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                <span>{t(`report.reason.${r}`)}</span>
              </label>
            ))}
          </fieldset>
          {error && (
            <p class="field-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" big disabled={!reason || busy}>
            {t('report.send')}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
