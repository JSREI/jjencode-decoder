/**
 * JS 字符串字面量内容的解析（不依赖 eval / Function）。
 *
 * jjencode 的 payload 最终会被拼进 `return"…"` 里交给 Function。
 * 我们要还原源码，就得按 JS 的转义规则把这段“字面量内容”解释一遍：
 *   `\141` → 'a'、`\u4e2d` → '中'、`\"` → '"'、`\\` → '\\'。
 * 这里只做纯文本解析，绝不执行任何代码。
 */

export type EscapeKind =
  | 'plain' // 没有转义，原样字符
  | 'octal' // \0 .. \377
  | 'hex' // \xHH
  | 'unicode' // \uHHHH / \u{...}
  | 'unicode-padded' // \uA0 这种少写前导零的写法（原始编码器的已知缺陷）
  | 'simple' // \n \t \b \f \r \v \0
  | 'quoted' // \" \' \\
  | 'line-continuation' // \ + 换行
  | 'other'; // 其它单字符转义

export interface EscapeToken {
  /** 解码后的字符（代理对会出现两个 token，见下） */
  char: string;
  /** 字符码 */
  code: number;
  /** 原始文本，如 "\\141" / "a" */
  raw: string;
  kind: EscapeKind;
  /** 这段原始文本在输入里的起止下标 */
  start: number;
  end: number;
  /** 是否为转义写法（raw 以反斜杠开头） */
  escaped: boolean;
}

export interface ParsedLiteral {
  /** 解码后的字符串值 */
  value: string;
  /** 逐字符 token，按出现顺序 */
  tokens: EscapeToken[];
}

const SIMPLE_ESCAPES: Record<string, number> = {
  b: 0x08,
  t: 0x09,
  n: 0x0a,
  v: 0x0b,
  f: 0x0c,
  r: 0x0d,
};

function isOctalDigit(ch: string): boolean {
  return ch >= '0' && ch <= '7';
}

function isHexDigit(ch: string): boolean {
  return /[0-9a-fA-F]/.test(ch);
}

/**
 * 解析字符串字面量的“内容”（不含两端引号）。
 *
 * 严格按 ECMAScript 的 StringLiteral 语义：
 *   - 八进制转义最多 3 位，首位 4-7 时最多 2 位；
 *   - \0 且后面不是数字时表示 NUL；
 *   - \8 / \9 是非八进制十进制转义，结果就是 '8' / '9'（sloppy 语义）；
 *   - \u{…} 支持大码点；
 *   - 其余 `\X` 结果就是 X。
 */
export function parseStringContent(text: string): ParsedLiteral {
  const tokens: EscapeToken[] = [];
  let value = '';

  const push = (char: string, raw: string, kind: EscapeKind, start: number, end: number) => {
    const code = [...char].length ? char.codePointAt(0)! : 0;
    tokens.push({ char, code, raw, kind, start, end, escaped: raw.length > 1 && raw.startsWith('\\') });
    value += char;
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch !== '\\') {
      // 普通字符：代理对整体作为一个码点输出
      const cp = text.codePointAt(i)!;
      const width = cp > 0xffff ? 2 : 1;
      const raw = text.slice(i, i + width);
      push(raw, raw, 'plain', i, i + width);
      i += width;
      continue;
    }

    const start = i;
    i++; // 跳过反斜杠
    if (i >= text.length) {
      // 末尾孤立的反斜杠：按 JS 语义是语法错误，这里宽容处理成字面反斜杠
      push('\\', '\\', 'other', start, start + 1);
      break;
    }

    const next = text[i];

    // 行继续符：\<行终止符>
    if (next === '\n' || next === '\r' || next === '\u2028' || next === '\u2029') {
      i++;
      if (next === '\r' && text[i] === '\n') i++;
      tokens.push({
        char: '',
        code: -1,
        raw: text.slice(start, i),
        kind: 'line-continuation',
        start,
        end: i,
        escaped: true,
      });
      continue;
    }

    // 八进制
    if (isOctalDigit(next)) {
      let digits = next;
      i++;
      const max = next <= '3' ? 3 : 2;
      while (digits.length < max && i < text.length && isOctalDigit(text[i])) {
        digits += text[i];
        i++;
      }
      const code = parseInt(digits, 8);
      push(String.fromCharCode(code), text.slice(start, i), 'octal', start, i);
      continue;
    }

    // 非八进制十进制转义 \8 \9
    if (next === '8' || next === '9') {
      i++;
      push(next, text.slice(start, i), 'other', start, i);
      continue;
    }

    // 十六进制 \xHH
    if (next === 'x' && isHexDigit(text[i + 1] ?? '') && isHexDigit(text[i + 2] ?? '')) {
      const code = parseInt(text.slice(i + 1, i + 3), 16);
      i += 3;
      push(String.fromCharCode(code), text.slice(start, i), 'hex', start, i);
      continue;
    }

    // Unicode \uHHHH 或 \u{…}
    if (next === 'u') {
      if (text[i + 1] === '{') {
        const close = text.indexOf('}', i + 2);
        const body = close > 0 ? text.slice(i + 2, close) : '';
        if (close > 0 && body.length > 0 && [...body].every(isHexDigit)) {
          const cp = parseInt(body, 16);
          if (cp <= 0x10ffff) {
            i = close + 1;
            push(String.fromCodePoint(cp), text.slice(start, i), 'unicode', start, i);
            continue;
          }
        }
      } else {
        // 原始 jjencode 对 U+0080..U+0FFF 会生成 \ua0、\u80 这类“位数不足”的转义，
        // 严格来说不是合法 JS。按原始意图补前导零还原（并标记为已知缺陷）。
        let digits = '';
        while (digits.length < 4 && isHexDigit(text[i + 1 + digits.length] ?? '')) {
          digits += text[i + 1 + digits.length];
        }
        if (digits.length > 0) {
          i += 1 + digits.length;
          const code = parseInt(digits, 16);
          push(
            String.fromCharCode(code),
            text.slice(start, i),
            digits.length === 4 ? 'unicode' : 'unicode-padded',
            start,
            i,
          );
          continue;
        }
      }
      // 无法解析的 \u：按“其它单字符转义”处理（保留 u）
      i++;
      push('u', text.slice(start, i), 'other', start, i);
      continue;
    }

    const simple = SIMPLE_ESCAPES[next];
    if (simple !== undefined) {
      i++;
      push(String.fromCharCode(simple), text.slice(start, i), 'simple', start, i);
      continue;
    }

    if (next === '"' || next === "'" || next === '\\') {
      i++;
      push(next, text.slice(start, i), 'quoted', start, i);
      continue;
    }
    if (next === '\n') {
      // 已在上面处理，这里不会到达
    }

    // 其它 \X：结果就是 X
    i++;
    push(next, text.slice(start, i), 'other', start, i);
  }

  return { value, tokens };
}

/** 判断一个 token 是否是孤立的高/低代理项 */
export function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
export function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}
