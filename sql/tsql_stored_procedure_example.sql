/* =====================================================================
   REFERENCE ONLY - SQL Server / Azure SQL / Synapse (T-SQL). Does NOT run in SQLite.
   The same "automate repetitive checks" idea as tools/dq_runner.py, written the way you would
   in a Microsoft data platform: a checks table + a stored procedure that runs them and logs
   results, scheduled by SQL Agent or called as a validation step in an ADF / Fabric pipeline.
   Learn to read and explain this; interviewers like "I wrote a reusable SP that..."
   ===================================================================== */

-- 1. Metadata-driven check definitions (add a row = add a check, no code change)
CREATE TABLE dq.check_definition (
    check_id     VARCHAR(20)  PRIMARY KEY,
    description  VARCHAR(200) NOT NULL,
    severity     VARCHAR(10)  NOT NULL,          -- Critical / High / Medium / Low
    check_sql    NVARCHAR(MAX) NOT NULL,         -- must return ONE number: failing records
    is_active    BIT NOT NULL DEFAULT 1
);

CREATE TABLE dq.check_result (
    run_id          UNIQUEIDENTIFIER,
    check_id        VARCHAR(20),
    status          VARCHAR(5),
    failing_records BIGINT,
    duration_ms     INT,
    run_at          DATETIME2 DEFAULT SYSUTCDATETIME()
);

INSERT INTO dq.check_definition VALUES
('DUP-01', 'No duplicate txn_id', 'Critical',
 N'SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM dw.fact_sales', 1),
('RECON-02', 'Row-hash compare stg vs fact', 'Critical',
 N'SELECT COUNT(*) FROM stg.pos_txn s JOIN dw.fact_sales f ON f.txn_id = s.txn_id
   WHERE HASHBYTES(''SHA2_256'', CONCAT_WS(''|'', s.date_key, s.product_code, s.qty, s.amount, s.payment_method))
      <> HASHBYTES(''SHA2_256'', CONCAT_WS(''|'', f.date_key, f.product_code, f.qty, f.amount, f.payment_method))', 1);

-- 2. The runner procedure
CREATE OR ALTER PROCEDURE dq.usp_run_checks
    @fail_on_critical BIT = 1
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @run_id UNIQUEIDENTIFIER = NEWID(), @check_id VARCHAR(20), @sql NVARCHAR(MAX),
            @failing BIGINT, @t0 DATETIME2;

    DECLARE c CURSOR LOCAL FAST_FORWARD FOR
        SELECT check_id, check_sql FROM dq.check_definition WHERE is_active = 1;
    OPEN c;
    FETCH NEXT FROM c INTO @check_id, @sql;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @t0 = SYSUTCDATETIME();
        DECLARE @wrapped NVARCHAR(MAX) = N'SELECT @n = (' + @sql + N')';
        EXEC sp_executesql @wrapped, N'@n BIGINT OUTPUT', @n = @failing OUTPUT;

        INSERT INTO dq.check_result (run_id, check_id, status, failing_records, duration_ms)
        VALUES (@run_id, @check_id, IIF(@failing = 0, 'PASS', 'FAIL'), @failing,
                DATEDIFF(MILLISECOND, @t0, SYSUTCDATETIME()));
        FETCH NEXT FROM c INTO @check_id, @sql;
    END
    CLOSE c; DEALLOCATE c;

    SELECT r.check_id, d.severity, r.status, r.failing_records, r.duration_ms
    FROM dq.check_result r JOIN dq.check_definition d ON d.check_id = r.check_id
    WHERE r.run_id = @run_id;

    -- quality gate: make the calling ADF/Fabric pipeline activity fail
    IF @fail_on_critical = 1 AND EXISTS (
        SELECT 1 FROM dq.check_result r JOIN dq.check_definition d ON d.check_id = r.check_id
        WHERE r.run_id = @run_id AND r.status = 'FAIL' AND d.severity = 'Critical')
        THROW 50001, 'Critical data-quality checks failed - load not promoted.', 1;
END;
GO

-- 3. Run it
EXEC dq.usp_run_checks;

/* Equivalents to know:
   Hashing      SQL Server: HASHBYTES('SHA2_256', ...), CHECKSUM(), BINARY_CHECKSUM(), CHECKSUM_AGG()
                Databricks/Spark: md5(), sha2(col, 256), xxhash64(), hash()
   Table diff   SQL Server: EXCEPT ; Spark: df1.exceptAll(df2) ; full outer join on keys
   Sampling     SQL Server: TABLESAMPLE (1 PERCENT) or WHERE ABS(CHECKSUM(key)) % 100 = 0 (repeatable)
                Spark: df.sample(fraction=0.01, seed=42)
   Frameworks   Great Expectations, dbt tests, Soda, Deequ, ADF Validation/Assert activities */
