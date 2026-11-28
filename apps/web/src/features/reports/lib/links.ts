/** 旧实验日志引用仍跳转到实验功能的退役说明。 */
export function isExperimentLogRef(href: string | null): boolean {
  return /^#?elg_[0-9a-z]+$/iu.test(href?.trim() ?? '');
}
