-- Development-only: takes the local D1 back to where the seed fills everything again.

DELETE FROM measurements;
DELETE FROM goals WHERE user_id = {{devUserId}};
DELETE FROM water_logs WHERE user_id = {{devUserId}};
DELETE FROM water_containers WHERE user_id = {{devUserId}};

UPDATE users
SET
  height_cm = NULL,
  reminder_time = NULL,
  measurement_fields = NULL,
  weight_unit = 'kg',
  length_unit = 'cm',
  water_enabled = 0,
  water_target_ml = NULL,
  water_stop_time = NULL
WHERE id = {{devUserId}};
