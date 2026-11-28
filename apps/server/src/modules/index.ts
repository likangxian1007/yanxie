/**
 * 模块注册表：脚手架已登记全部模块，后续线程只改各自模块目录，不需要改这里。
 * 新增模块时再在此追加一行。
 */
import type { ModuleDef } from './types';
import { authModule } from './auth';
import { projectsModule } from './projects';
import { timelineModule } from './timeline';
import { threadsModule } from './threads';
import { agentsModule } from './agents';
import { memoryModule } from './memory';
import { claimsModule } from './claims';
import { routinesModule } from './routines';
import { filesModule } from './files';
import { inboxModule } from './inbox';
import { documentsModule } from './documents';
import { reportsModule } from './reports';
import { notebooksModule } from './notebooks';
import { harnessModule } from './harness';
import { libraryModule } from './library';
import { prefsModule } from './prefs';
import { versioningModule } from './versioning';
import { researchModule } from './research';
import { sharingModule } from './sharing';
import { integrationsModule } from './integrations';
import { mcpModule } from './mcp';
import { notifyModule } from './notify';
import { feedbackModule } from './feedback';
import { adminModule } from './admin';
import { billingModule } from './billing';
import { hybridModule } from './hybrid';
import { publishingModule } from './publishing';
import { pdfTranslateModule } from './pdf-translate';
import { avatarsModule } from './avatars';
import { projectTodosModule } from './project-todos';
import { resultsModule } from './results';
import { pagesModule } from './pages';
import { computeModule } from './compute';

export { healthModule } from './health';

/** 挂在 /api/v1 下的业务模块 */
export const apiModules: ModuleDef[] = [
  authModule,
  avatarsModule,
  projectsModule,
  timelineModule,
  threadsModule,
  agentsModule,
  memoryModule,
  claimsModule,
  routinesModule,
  projectTodosModule,
  filesModule,
  inboxModule,
  documentsModule,
  reportsModule,
  notebooksModule,
  harnessModule,
  libraryModule,
  prefsModule,
  hybridModule,
  pdfTranslateModule,
  computeModule,
  versioningModule,
  researchModule,
  sharingModule,
  integrationsModule,
  mcpModule,
  notifyModule,
  feedbackModule,
  adminModule,
  billingModule,
  publishingModule,
  resultsModule,
  pagesModule,
];
