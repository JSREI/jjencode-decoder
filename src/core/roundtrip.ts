/**
 * 往返校验：把“编码 → 解码”这条闭环的结果与真实 JS 语义对齐。
 *
 * 这一步只看两件事，都不执行任何代码：
 *   1. 内层 `return"…"` 这段文本交给 acorn 解析。它编译不过，就说明真实浏览器
 *      在运行时构造 Function 时也会抛语法错误（`\u800`、裸换行等）；
 *   2. 解码器还原出的源码是否与用户输入逐字符相同。相同说明往返无损，
 *      不同则说明转义被并位/补零，属于参考编码器的已知缺陷。
 */

import { parse } from 'acorn';
import { analyze } from './analyze';

export interface RoundTrip {
  /** 解码器还原出的源码 */
  decoded: string;
  /** 与输入是否逐字符相同 */
  same: boolean;
  /** 第一个不同的下标；-1 表示没有差异 */
  firstDiff: number;
  /** 真实浏览器编译内层 Function 时会报的语法错误；null 表示能编译 */
  syntaxError: string | null;
  /** 解码器给出的警告（补零转义等） */
  warnings: string[];
  /** 解码本身能否进行 */
  analyzable: boolean;
}

export function checkRoundTrip(source: string, cipher: string): RoundTrip | null {
  if (!cipher) return null;

  const analysis = analyze(cipher);
  const body = analysis.payload?.innerBody ?? '';

  let syntaxError: string | null = null;
  if (body) {
    try {
      parse(body, { ecmaVersion: 'latest', allowReturnOutsideFunction: true });
    } catch (error) {
      syntaxError = (error as Error).message;
    }
  }

  const decoded = analysis.source;
  let firstDiff = -1;
  if (decoded !== source) {
    const max = Math.min(decoded.length, source.length);
    firstDiff = 0;
    while (firstDiff < max && decoded[firstDiff] === source[firstDiff]) firstDiff++;
  }

  return {
    decoded,
    same: decoded === source,
    firstDiff,
    syntaxError,
    warnings: analysis.warnings,
    analyzable: analysis.ok,
  };
}

/** 把不可见字符显示成转义，便于在 diff 里比对 */
export function visibleChar(ch: string | undefined): string {
  if (ch === undefined) return '∅';
  const code = ch.codePointAt(0)!;
  if (ch === '\\') return '\\\\';
  if (ch === '\n') return '\\n';
  if (ch === '\r') return '\\r';
  if (ch === '\t') return '\\t';
  if (code < 0x20 || code === 0x7f) return '\\x' + code.toString(16).padStart(2, '0');
  return ch;
}

/** 取差异位置附近的上下文，返回 [左侧, 原文该位, 解码该位, 右侧] */
export function diffExcerpt(
  source: string,
  decoded: string,
  index: number,
  span = 12,
): { before: string; want: string; got: string; after: string } {
  if (index < 0) return { before: '', want: '', got: '', after: '' };
  const from = Math.max(0, index - span);
  const to = Math.min(Math.max(source.length, decoded.length), index + span + 1);
  return {
    before: [...source.slice(from, index)].map(visibleChar).join(''),
    want: visibleChar(source[index]),
    got: visibleChar(decoded[index]),
    after: [...source.slice(index + 1, to)].map(visibleChar).join(''),
  };
}
