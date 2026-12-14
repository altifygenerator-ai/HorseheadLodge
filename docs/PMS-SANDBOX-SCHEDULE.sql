drop function if exists pms_private.install_sandbox_reader(jsonb);
-- Apply PMS-FINANCE-NONCE.sql before scheduling. Only the database scheduler may issue a one-time trigger.
select cron.schedule('horsehead-sandbox-finance','*/10 * * * *','select pms_private.run_finance_scan()');
