import oracledb from 'oracledb';
import {
  GABS_ACCOUNT_MASTER_VIEW,
  GABS_COMPUTER_SYSTEM,
  GABS_DB_CONNECT,
  GABS_DB_PASSWORD,
  GABS_DB_USER,
  GABS_INTERFACE_VIEW,
  GABS_PAYMENT_METHOD,
  GABS_REV_COLLECTOR_ID,
  GABS_REV_OFFICE,
  GABS_SOURCE_NAME,
} from '../globals';

export interface GabsBatchInsertLine {
  batchRecordNo: number;
  segment1: string;
  segment2: string;
  amount: number;
}

export interface GabsBatchInsertInput {
  orgBatchNo: string;
  batchDate: Date;
  comments: string;
  lines: GabsBatchInsertLine[];
}

export interface GabsBatchResultRow {
  batchRecordNo: number;
  gabsBatchNumber?: string;
  errorCode?: string;
}

/**
 * Thrown when the connection dropped during COMMIT: the batch may or may not have
 * landed in GABS. Callers must query GABS for the ORG_BATCH_NO before retrying or
 * releasing the payments.
 */
export class GabsOracleCommitUncertainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GabsOracleCommitUncertainError';
  }
}

// Defaults for the segment columns GABS requires but the platform does not populate.
const DEFAULT_SEGMENTS = {
  segment3: '00000',
  segment4: '00000',
  segment5: '000',
  segment6: '000',
  segment7: '0000',
  segment8: '00000',
};

async function getConnection(): Promise<oracledb.Connection> {
  if (!GABS_DB_CONNECT || !GABS_DB_USER || !GABS_DB_PASSWORD) {
    throw new Error('GABS database is not configured (GABS_DB_CONNECT/GABS_DB_USER/GABS_DB_PASSWORD)');
  }
  // node-oracledb thin mode needs no Oracle client installed.
  return oracledb.getConnection({
    user: GABS_DB_USER,
    password: GABS_DB_PASSWORD,
    connectString: GABS_DB_CONNECT,
  });
}

/**
 * Check whether a department/account pair exists in the GABS account master view.
 */
export async function findAccountPair(department: string, accountNumber: string): Promise<boolean> {
  let conn: oracledb.Connection | undefined;
  try {
    conn = await getConnection();
    const result = await conn.execute(
      `SELECT 1 AS FOUND FROM ${GABS_ACCOUNT_MASTER_VIEW} ` +
      `WHERE DEPARTMENT = :department AND ACCOUNT_NUMBER = :accountNumber AND ROWNUM = 1`,
      { department, accountNumber },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
    return (result.rows?.length ?? 0) > 0;
  } finally {
    if (conn) {
      await conn.close();
    }
  }
}

/**
 * Insert every line of one batch into the GABS interface view and commit once.
 * Rolls back on any pre-commit failure. Throws GabsOracleCommitUncertainError if
 * the commit itself fails, because the outcome is then unknown.
 */
export async function insertGabsBatch(input: GabsBatchInsertInput): Promise<void> {
  const conn = await getConnection();
  const sql =
    `INSERT INTO ${GABS_INTERFACE_VIEW} (` +
    `SOURCE_NAME, COMPUTER_SYSTEM, ORG_BATCH_NO, BATCH_RECORD_NO, BATCH_DATE, COMMENTS, ` +
    `REV_COLLECTOR_ID, REVENUE_OFFICE, PAYMENT_METHOD, AMOUNT, ` +
    `SEGMENT1, SEGMENT2, SEGMENT3, SEGMENT4, SEGMENT5, SEGMENT6, SEGMENT7, SEGMENT8` +
    `) VALUES (` +
    `:sourceName, :computerSystem, :orgBatchNo, :batchRecordNo, :batchDate, :comments, ` +
    `:revCollectorId, :revenueOffice, :paymentMethod, :amount, ` +
    `:segment1, :segment2, :segment3, :segment4, :segment5, :segment6, :segment7, :segment8` +
    `)`;

  try {
    for (const line of input.lines) {
      await conn.execute(sql, {
        sourceName: GABS_SOURCE_NAME,
        computerSystem: GABS_COMPUTER_SYSTEM,
        orgBatchNo: input.orgBatchNo,
        batchRecordNo: line.batchRecordNo,
        batchDate: input.batchDate,
        comments: input.comments,
        revCollectorId: GABS_REV_COLLECTOR_ID,
        revenueOffice: GABS_REV_OFFICE,
        paymentMethod: GABS_PAYMENT_METHOD,
        amount: Number(line.amount.toFixed(2)),
        segment1: line.segment1,
        segment2: line.segment2,
        ...DEFAULT_SEGMENTS,
      });
    }
  } catch (error) {
    try {
      await conn.rollback();
    } catch {
      // rollback failure must not mask the original insert error
    }
    await conn.close();
    throw error;
  }

  try {
    await conn.commit();
  } catch (error) {
    await conn.close();
    throw new GabsOracleCommitUncertainError(
      `GABS commit outcome is unknown for batch ${input.orgBatchNo}: ${(error as Error).message}`,
    );
  }
  await conn.close();
}

/**
 * Read the posting result of every line of a batch back from GABS.
 */
export async function readGabsBatchResults(orgBatchNo: string): Promise<GabsBatchResultRow[]> {
  let conn: oracledb.Connection | undefined;
  try {
    conn = await getConnection();
    const result = await conn.execute(
      `SELECT BATCH_RECORD_NO, GABS_BATCH_NUMBER, BATCH_ERROR_CODE ` +
      `FROM ${GABS_INTERFACE_VIEW} WHERE ORG_BATCH_NO = :orgBatchNo ORDER BY BATCH_RECORD_NO`,
      { orgBatchNo },
      { outFormat: oracledb.OUT_FORMAT_OBJECT },
    );
    return ((result.rows ?? []) as any[]).map((row) => ({
      batchRecordNo: Number(row.BATCH_RECORD_NO),
      gabsBatchNumber: row.GABS_BATCH_NUMBER ? String(row.GABS_BATCH_NUMBER) : undefined,
      errorCode: row.BATCH_ERROR_CODE ? String(row.BATCH_ERROR_CODE) : undefined,
    }));
  } finally {
    if (conn) {
      await conn.close();
    }
  }
}
