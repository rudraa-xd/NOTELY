import type { Id, TimeService } from '@/core/contracts';
import type { Orm, SqlConnection } from './client';

/** What the composition root hands to every service. */
export interface ServiceContext {
  conn: SqlConnection;
  orm: Orm;
  time: TimeService;
  newId: () => Id;
}
