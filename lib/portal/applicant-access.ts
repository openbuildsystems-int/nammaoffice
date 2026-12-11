import type {PortalActor} from './access';
import type {Job} from './model';
import {hasModule, isAdmin} from '../studio/permissions';

/** Original posters keep applicant access; new publishing requires a staff module grant. */
export function canReviewJobApplicants(actor: PortalActor, job: Pick<Job, 'created_by' | 'staff_created_by'>) {
  return actor.type === 'staff'
    ? hasModule(actor.user, 'opportunities') && (isAdmin(actor.user) || job.staff_created_by === actor.user.id)
    : job.created_by === actor.user.id;
}
