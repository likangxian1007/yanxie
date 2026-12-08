import type { ComponentType } from 'react';
import { Compaction } from './Compaction';
import { ContextAssembly } from './ContextAssembly';
import { Coordination } from './Coordination';
import { Crdt } from './Crdt';
import {
  Architecture,
  BillingFlow,
  ClaimConflict,
  CoordinatorDispatch,
  Deployment,
  DesktopControl,
  EventBus,
  GoalTodos,
  HybridRouting,
  Integrations,
  LatexCompile,
  LibraryPipeline,
  ModelRouting,
  NotebookKernel,
  PdfTranslate,
  PublishingPipeline,
  InteractivePages,
  ResearchRun,
  SlidesMotion,
  SubagentFanout,
  Tools,
  TurnLoop,
  WakeRouting,
  WebSearch,
} from './flows';
import { Security, Stack } from './LayerDiagrams';
import { Memory } from './Memory';
import { Permissions } from './Permissions';
import { ProposalMerge } from './ProposalMerge';

/** 示意图注册表：正文里 ::diagram[名字] 会挂载这里的组件（名字清单见 CONTENT.md） */
export const DIAGRAMS: Record<string, ComponentType> = {
  architecture: Architecture,
  'coordinator-dispatch': CoordinatorDispatch,
  'wake-routing': WakeRouting,
  'turn-loop': TurnLoop,
  'context-assembly': ContextAssembly,
  compaction: Compaction,
  'model-routing': ModelRouting,
  'event-bus': EventBus,
  crdt: Crdt,
  'claim-conflict': ClaimConflict,
  'hybrid-routing': HybridRouting,
  'proposal-merge': ProposalMerge,
  'billing-flow': BillingFlow,
  stack: Stack,
  coordination: Coordination,
  'goal-todos': GoalTodos,
  tools: Tools,
  memory: Memory,
  permissions: Permissions,
  security: Security,
  integrations: Integrations,
  deployment: Deployment,
  'library-pipeline': LibraryPipeline,
  'web-search': WebSearch,
  'latex-compile': LatexCompile,
  'notebook-kernel': NotebookKernel,
  'research-run': ResearchRun,
  'publishing-pipeline': PublishingPipeline,
  'interactive-pages': InteractivePages,
  'pdf-translate': PdfTranslate,
  'subagent-fanout': SubagentFanout,
  'slides-motion': SlidesMotion,
  'desktop-control': DesktopControl,
};
