import { CodedError } from '@/core/result';
import type { SqlConnection } from './client';

/**
 * A stable connection for services. Restore and erase replace the real one underneath, so services
 * never hold on to a closed database.
 */
export function createLiveConnection(current: () => SqlConnection | null): SqlConnection {
  const live = () => {
    const c = current();
    if (!c) throw new CodedError('DB_UNAVAILABLE');
    return c;
  };
  return {
    exec: (sql) => live().exec(sql),
    run: (sql, params) => live().run(sql, params),
    all: (sql, params) => live().all(sql, params),
    raw: (sql, params) => live().raw(sql, params),
    get: (sql, params) => live().get(sql, params),
    prepare: (sql) => live().prepare(sql),
    close: () => live().close(),
  };
}
