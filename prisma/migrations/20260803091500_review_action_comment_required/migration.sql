-- A return without a reason is a dead end for the submitter and an empty audit
-- entry for TWD. The rule is enforced in the review action; this constraint
-- makes it true of the table itself, so no future code path, script or manual
-- insert can record a reasonless return.
--
-- APPROVE comments stay optional: approval needs no justification beyond the
-- approval itself.
ALTER TABLE review_actions
  ADD CONSTRAINT return_requires_comment
  CHECK (action <> 'RETURN' OR (comments IS NOT NULL AND btrim(comments) <> ''));
