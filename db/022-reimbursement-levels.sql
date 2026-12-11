-- Extend the existing two-stage workflow without rewriting old approvals.
ALTER TABLE studio_reimbursement_departments
  ADD COLUMN approval_levels integer[] NOT NULL DEFAULT '{1,2}',
  ADD COLUMN level_labels text[] NOT NULL DEFAULT ARRAY['Department review','Second approval','VP approval'],
  ADD COLUMN third_ids text[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT reimbursement_department_levels CHECK (approval_levels IN ('{1}','{2}','{3}','{1,2}','{1,3}','{2,3}','{1,2,3}')),
  ADD CONSTRAINT reimbursement_department_labels CHECK (cardinality(level_labels)=3 AND array_position(level_labels,NULL) IS NULL);

ALTER TABLE studio_reimbursements
  ADD COLUMN approval_levels integer[] NOT NULL DEFAULT '{1,2}',
  ADD COLUMN level_labels text[] NOT NULL DEFAULT ARRAY['Department review','Second approval','VP approval'],
  ADD COLUMN third_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN third_approved_by text REFERENCES "user"(id),
  ADD COLUMN third_approved_at timestamptz;

-- Replace only the old status/two-stage prerequisites. Keep all amount,
-- payment, ownership, file and independence constraints from migration 018.
DO $$ DECLARE item record;
BEGIN
  FOR item IN SELECT conname FROM pg_constraint
    WHERE conrelid='studio_reimbursements'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
      AND (pg_get_constraintdef(oid) LIKE '%department_approved_by%'
        OR pg_get_constraintdef(oid) LIKE '%second_approved_by%'
        OR conname='studio_reimbursements_status_check')
  LOOP EXECUTE format('ALTER TABLE studio_reimbursements DROP CONSTRAINT %I',item.conname); END LOOP;
END $$;
ALTER TABLE studio_reimbursements
  ADD CONSTRAINT reimbursement_status CHECK(status IN ('draft','pending_department','pending_second','pending_third','ready_for_payment','rejected','paid','withdrawn')),
  ADD CONSTRAINT reimbursement_levels CHECK(approval_levels IN ('{1}','{2}','{3}','{1,2}','{1,3}','{2,3}','{1,2,3}')),
  ADD CONSTRAINT reimbursement_labels CHECK(cardinality(level_labels)=3 AND array_position(level_labels,NULL) IS NULL),
  ADD CONSTRAINT reimbursement_third_independent CHECK(third_approved_by IS NULL OR
    (third_approved_by<>created_by AND third_approved_by IS DISTINCT FROM department_approved_by AND third_approved_by IS DISTINCT FROM second_approved_by)),
  ADD CONSTRAINT reimbursement_decision_dates CHECK(
    (department_approved_by IS NULL)=(department_approved_at IS NULL) AND
    (second_approved_by IS NULL)=(second_approved_at IS NULL) AND
    (third_approved_by IS NULL)=(third_approved_at IS NULL)),
  ADD CONSTRAINT reimbursement_configured_decisions CHECK(
    (department_approved_by IS NULL OR 1=ANY(approval_levels)) AND
    (second_approved_by IS NULL OR 2=ANY(approval_levels)) AND
    (third_approved_by IS NULL OR 3=ANY(approval_levels))),
  ADD CONSTRAINT reimbursement_pending_level CHECK(
    (status<>'pending_department' OR 1=ANY(approval_levels)) AND
    (status<>'pending_second' OR (2=ANY(approval_levels) AND (NOT 1=ANY(approval_levels) OR department_approved_by IS NOT NULL))) AND
    (status<>'pending_third' OR (3=ANY(approval_levels) AND (NOT 1=ANY(approval_levels) OR department_approved_by IS NOT NULL) AND (NOT 2=ANY(approval_levels) OR second_approved_by IS NOT NULL)))),
  ADD CONSTRAINT reimbursement_payment_approvals CHECK(status NOT IN ('ready_for_payment','paid') OR
    ((NOT 1=ANY(approval_levels) OR department_approved_by IS NOT NULL) AND
     (NOT 2=ANY(approval_levels) OR second_approved_by IS NOT NULL) AND
     (NOT 3=ANY(approval_levels) OR third_approved_by IS NOT NULL)));

-- Named departments from the supplied 21 October chart. Head names are labels,
-- not account grants: an administrator must map verified staff logins and finance
-- before activation. Existing departments and submitted claims are untouched.
INSERT INTO studio_reimbursement_departments(id,name,active,approval_levels,level_labels)
VALUES
 ('90bb16b5-916c-41fa-bfe5-43ace38c2101','Infra',false,'{1,2,3}',ARRAY['Akilan','Pavish','Harishankher Selvaraj (VP)']),
 ('90bb16b5-916c-41fa-bfe5-43ace38c2102','Operations - Kongu',false,'{1,2,3}',ARRAY['Keerthi','Ops head','Harishankher Selvaraj (VP)']),
 ('90bb16b5-916c-41fa-bfe5-43ace38c2103','Operations - Delta',false,'{1,2,3}',ARRAY['Pradeep','Ops head','Harishankher Selvaraj (VP)']),
 ('90bb16b5-916c-41fa-bfe5-43ace38c2104','Sales',false,'{2,3}',ARRAY['Department review','Pramod','Harishankher Selvaraj (VP)']),
 ('90bb16b5-916c-41fa-bfe5-43ace38c2105','Common Reimbursement',false,'{3}',ARRAY['Department review','Second approval','Harishankher Selvaraj (VP)'])
ON CONFLICT DO NOTHING;
