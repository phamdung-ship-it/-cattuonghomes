import { CORE_JOBS } from './core';
import { PROJECT_JOBS } from './project';
import { OFFICE_JOBS } from './office';
import type { StaffJob } from './types';

/** Every duty of the thirteen digital staff; each group lives in its own file. */
export const STAFF_JOBS: StaffJob[] = [...CORE_JOBS, ...PROJECT_JOBS, ...OFFICE_JOBS];
