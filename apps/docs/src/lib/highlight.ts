/**
 * 轻量代码着色：注释 / 字符串 / 关键字 / 数字四类。逐字符扫描，先切片再转义，不会产生错乱的 HTML。
 * 只为可读性服务，不追求语法准确。
 */
const KEYWORDS = new Set(
  (
    'const let var function return if else for while do switch case break continue new class extends ' +
    'import export from default async await try catch finally throw typeof instanceof in of interface ' +
    'type enum implements public private protected readonly static true false null undefined void this ' +
    'select from where insert into update set delete create table index unique primary key references ' +
    'and or not null on join left inner order by group limit returning begin commit rollback with as ' +
    'def lambda yield pass none elif'
  ).split(' '),
);

export function escapeHtml(s: string): string {
  return s
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');
}

const span = (cls: string, text: string) => `<span class="${cls}">${escapeHtml(text)}</span>`;

export function highlight(code: string, lang: string): string {
  const l = lang.toLowerCase();
  if (!l || l === 'text' || l === 'txt' || l === 'plain') return escapeHtml(code);
  const hashComment = [
    'bash',
    'sh',
    'shell',
    'yaml',
    'yml',
    'py',
    'python',
    'toml',
    'caddy',
    'dockerfile',
    'env',
  ].includes(l);
  const slashComment = !['bash', 'sh', 'shell', 'yaml', 'yml', 'md', 'markdown', 'env'].includes(l);
  const dashComment = l === 'sql';
  let out = '';
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i]!;
    const rest = code.slice(i, i + 2);
    // 注释到行尾
    if (
      (slashComment && rest === '//') ||
      (hashComment && c === '#') ||
      (dashComment && rest === '--')
    ) {
      const end = code.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += span('tok-c', code.slice(i, stop));
      i = stop;
      continue;
    }
    if (slashComment && rest === '/*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      out += span('tok-c', code.slice(i, stop));
      i = stop;
      continue;
    }
    // 字符串（同一行内）
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < n && code[j] !== c && !(c !== '`' && code[j] === '\n')) {
        if (code[j] === '\\') j += 1;
        j += 1;
      }
      const stop = Math.min(n, j + 1);
      out += span('tok-s', code.slice(i, stop));
      i = stop;
      continue;
    }
    // 数字
    if (/[0-9]/u.test(c) && (i === 0 || !/[\w$]/u.test(code[i - 1]!))) {
      const m = /^[0-9][0-9_]*(?:\.[0-9]+)?(?:e[+-]?\d+)?[kKmM%]?/u.exec(code.slice(i));
      const t = m ? m[0] : c;
      out += span('tok-n', t);
      i += t.length;
      continue;
    }
    // 标识符 / 关键字
    if (/[A-Za-z_$]/u.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/u.exec(code.slice(i))!;
      const w = m[0];
      out += KEYWORDS.has(l === 'sql' ? w.toLowerCase() : w) ? span('tok-k', w) : escapeHtml(w);
      i += w.length;
      continue;
    }
    out += escapeHtml(c);
    i += 1;
  }
  return out;
}
