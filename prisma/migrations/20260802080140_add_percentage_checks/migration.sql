ALTER TABLE progress_reports
  ADD CONSTRAINT actual_percentage_range CHECK ("actualPercentage" >= 0 AND "actualPercentage" <= 100);

ALTER TABLE project_targets
  ADD CONSTRAINT planned_percentage_range CHECK ("plannedPercentage" >= 0 AND "plannedPercentage" <= 100);