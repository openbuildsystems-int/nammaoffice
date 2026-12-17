'use client';

import {useActionDialog} from '@/components/ui/ActionDialog';
import type {Job} from '@/lib/portal/model';
import {api} from './shared';

export function DeleteJobButton({job, onDeleted}: {job: Job; onDeleted: () => void}) {
  const {confirm, dialog} = useActionDialog();
  if (!job.can_delete) return null;

  function ask() {
    void confirm({
      title: 'Delete job listing?',
      description: `“${job.draft.title}” at ${job.company_name} will disappear from job lists and its public link will stop working. Existing applications will remain in Applicants. You cannot undo this action.`,
      tone: 'danger',
      confirmLabel: 'Delete job',
      onConfirm: async () => {
        await api('/api/studio/job-portal/jobs/' + job.id, 'DELETE', {revision: job.revision});
        onDeleted();
      },
    });
  }

  return <><button type="button" className="p-button danger" onClick={ask}>Delete job</button>{dialog}</>;
}
