import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
} from 'react';

type TextField = HTMLInputElement | HTMLTextAreaElement;

/**
 * 给「输入即同步到 URL / 外部状态」的搜索框用，避免打断中文输入法。
 *
 * 问题：受控输入框的 value 直接取自 URL 时，每次按键都要先写 URL、等路由重渲染
 * 再回填；拼音组合期间这一来一回会把输入框改回旧值，输入法的组合被打断，
 * 输入框里留下 "wwewenwen" 这类重复拼音。
 *
 * 做法：输入框只认本地 draft；组合期间（compositionstart → compositionend）
 * 只改 draft，不往外提交；组合结束或普通按键时才调用 onCommit。外部值变化时，
 * 如果是自己刚提交过的值（URL 追上来了）就忽略，只有别处改了值（清除按钮、
 * 前进后退）才回填，且不在组合期间回填。
 */
export function useImeSafeInput(value: string, onCommit: (next: string) => void) {
  const [draft, setDraft] = useState(value);
  const composing = useRef(false);
  /** 已提交、外部还没追上的值，按提交顺序排列 */
  const pending = useRef<string[]>([]);
  const lastCommitted = useRef(value);
  const latestValue = useRef(value);
  const commitRef = useRef(onCommit);
  useLayoutEffect(() => {
    commitRef.current = onCommit;
    latestValue.current = value;
  });

  useEffect(() => {
    const i = pending.current.indexOf(value);
    if (i >= 0) {
      // 自己提交过的值回来了：丢掉它和更早的，不回填，免得盖掉更新的 draft
      pending.current.splice(0, i + 1);
      return;
    }
    if (composing.current) return;
    pending.current = [];
    lastCommitted.current = value;
    // 外部改了值（清除、前进后退、别的控件）：同步进输入框
    setDraft(value);
  }, [value]);

  const commit = useCallback((next: string) => {
    if (next === lastCommitted.current) return;
    lastCommitted.current = next;
    if (next !== latestValue.current) {
      pending.current.push(next);
      if (pending.current.length > 50) pending.current.shift();
    }
    commitRef.current(next);
  }, []);

  const onChange = useCallback(
    (e: ChangeEvent<TextField>) => {
      const next = e.target.value;
      setDraft(next);
      const native = e.nativeEvent as InputEvent | undefined;
      if (composing.current || native?.isComposing) return;
      commit(next);
    },
    [commit],
  );

  const onCompositionStart = useCallback(() => {
    composing.current = true;
  }, []);

  const onCompositionEnd = useCallback(
    (e: CompositionEvent<TextField>) => {
      composing.current = false;
      const next = e.currentTarget.value;
      setDraft(next);
      commit(next);
    },
    [commit],
  );

  /** 程序化改值（清除按钮等）：立即显示并提交 */
  const setValue = useCallback(
    (next: string) => {
      composing.current = false;
      setDraft(next);
      commit(next);
    },
    [commit],
  );

  return {
    value: draft,
    setValue,
    /** 直接展开到 <input> / <Input> 上 */
    inputProps: { value: draft, onChange, onCompositionStart, onCompositionEnd },
  };
}
