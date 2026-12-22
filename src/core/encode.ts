/**
 * jjencode 编码：把源码文本变成密文。
 *
 * 逐字节对齐 utisam 的原始实现（见 ./reference.ts）。这里额外提供：
 *   - 输入校验（哪些字符会被参考实现弄坏，提前告诉用户）；
 *   - 一份“可阅读”的分段结果，供 UI 展示每个字符走了哪条分支。
 */

import { jjencode } from './reference';

/** 参考实现中，按十六进制位查表的 16 个名字（顺序即 0..f） */
export const KEY_TABLE = [
  '___',
  '__$',
  '_$_',
  '_$$',
  '$__',
  '$_$',
  '$$_',
  '$$$',
  '$___',
  '$__$',
  '$_$_',
  '$_$$',
  '$$__',
  '$$_$',
  '$$$_',
  '$$$$',
] as const;

/** 字符走的编码分支 */
export type CharBranch =
  | 'literal-quote' // 引号/反斜杠：拼进特殊转义
  | 'literal-punct' // 标点：原样保留
  | 'dictionary' // 0-9 a-f：直接查字典
  | 'keyword-l' // 'l' 走 (![]+"")
  | 'keyword-o' // 'o' 走 ._$
  | 'keyword-t' // 't' 走 .__
  | 'keyword-u' // 'u' 走 ._
  | 'octal' // 其它 ASCII：八进制
  | 'hex'; // 非 ASCII：\uXXXX

export interface EncodedChar {
  /** 在源码中的 UTF-16 下标 */
  index: number;
  /** 字符本身 */
  char: string;
  /** 字符码 */
  code: number;
  /** 对应的分支 */
  branch: CharBranch;
  /** 八进制或十六进制数字位（0..15）；无则空 */
  digits: number[];
  /** 数字位文本："141" / "4e2d" */
  digitText: string;
  /** 这段字符在密文 payload 中的原始片段 */
  raw: string;
  /** 是否有损：参考实现会弄坏这个字符 */
  lossy: boolean;
  /** 人类可读的说明 */
  note: string;
}

export interface EncodeResult {
  /** 源码 */
  source: string;
  /** 完整密文 */
  cipher: string;
  /** 全局变量名 */
  gv: string;
  /** 分字符解析 */
  chars: EncodedChar[];
  /** 非致命警告（例如某些字符会被参考实现弄坏） */
  warnings: string[];
  /** 是否有字符会被弄坏 */
  lossy: boolean;
}

export const DEFAULT_GV = '$';

/**
 * 判断单个字符在参考实现下是否会被弄坏。
 *
 * 参考实现对 `"` 和 `\` 的分支写的是 `s += "\\\\\\" + char.toString(16)`，
 * 生成的是字面量 `\\\"` / `\\\\`。经两次字符串反转义后：
 *   - `"` 恰好还原成 `\"`，可以穿过第二层 Function 的字符串，结果正确；
 *   - 但 `\` 生成的四反斜杠会还原成两个反斜杠，第二层 Function 再把 `\\` 解释成 `\`，
 *     也就是原本 1 个反斜杠变成 1 个反斜杠——看似无损，实际只有当源码里反斜杠成对出现时才稳。
 * 另外 0x7f(DEL) 与 0x01..0x08 等控制字符会被投进“原样保留”的标点分支，
 * 直接塞进字符串字面量里，任何解析器都会报错。
 */
function lossReason(code: number): string | null {
  if (code === 0x7f) return 'DEL (0x7f) 落在“原样保留”分支，会被直接写进字符串字面量，语法错误';
  if (code >= 0x01 && code <= 0x08) return 'C0 控制字符落在“原样保留”分支，会被直接写进字符串字面量，语法错误';
  if (code === 0x0b || code === 0x0c) return '垂直制表/换页符落在“原样保留”分支，会被直接写进字符串字面量，语法错误';
  return null;
}

/** U+0080..U+0FFF 的 \\uXXXX 不足四位，原始编码器不会补零 */
function hasPaddedUnicodeBug(code: number): boolean {
  return code >= 0x80 && code <= 0x0fff;
}

/**
 * 按参考实现的分支规则重新走一遍每个字符，产出可展示的细节。
 * 它不依赖密文，只回答“这个字符会被怎么编码”。
 */
export function renderPayloadChars(source: string, gv = DEFAULT_GV): EncodedChar[] {
  const chars: EncodedChar[] = [];
  const b = KEY_TABLE as readonly string[];

  for (let i = 0; i < source.length; i++) {
    const char = source.charAt(i);
    const n = source.charCodeAt(i);
    const base: EncodedChar = {
      index: i,
      char,
      code: n,
      branch: 'literal-punct',
      digits: [],
      digitText: '',
      raw: '',
      lossy: false,
      note: '',
    };

    const reason = lossReason(n);
    if (reason) {
      base.lossy = true;
      base.note = reason;
    }

    if (n === 0x22 || n === 0x5c) {
      // String.prototype.toString 忽略参数，返回字符本身（与原始实现一致）
      const hex = char.toString();
      base.branch = 'literal-quote';
      base.digitText = hex;
      base.raw = '"\\\\\\' + hex + '"';
      // 注意：char.toString(16) 对字符串忽略参数，返回字符本身，
      // 所以这里实际写进密文的是 `\\\"`（引号）或 `\\\\`（反斜杠）。
      base.note =
        n === 0x22
          ? '引号：写成 "\\\\\\""，第一次 Function 反转义后得到 \\"，第二次还原成 "'
          : '反斜杠：写成 "\\\\\\\\"，第一次反转义得到 \\\\，第二次还原成 \\';
    } else if (
      (0x21 <= n && n <= 0x2f) ||
      (0x3a <= n && n <= 0x40) ||
      (0x5b <= n && n <= 0x60) ||
      (0x7b <= n && n <= 0x7f)
    ) {
      base.branch = 'literal-punct';
      base.raw = char;
      base.note = '标点：原样留在字符串里';
    } else if ((0x30 <= n && n <= 0x39) || (0x61 <= n && n <= 0x66)) {
      const key = b[n < 0x40 ? n - 0x30 : n - 0x57];
      base.branch = 'dictionary';
      base.raw = gv + '.' + key;
      base.note = `0-9 / a-f 可直接查字典：${gv}.${key}`;
    } else if (n === 0x6c) {
      base.branch = 'keyword-l';
      base.raw = '(![]+"")[' + gv + '._$_]';
      base.note = 'l 来自 "false"[2]：(![]+"") 这个布尔串的下标';
    } else if (n === 0x6f) {
      base.branch = 'keyword-o';
      base.raw = gv + '._$';
      base.note = 'o 复用了 constructor 拼装时留下的 ' + gv + '._$';
    } else if (n === 0x74) {
      base.branch = 'keyword-t';
      base.raw = gv + '.__';
      base.note = 't 复用了 ' + gv + '.__';
    } else if (n === 0x75) {
      base.branch = 'keyword-u';
      base.raw = gv + '._';
      base.note = 'u 复用了 ' + gv + '._';
    } else if (n < 128) {
      const octal = n.toString(8);
      base.branch = 'octal';
      base.digitText = octal;
      base.digits = [...octal].map((c) => Number(c));
      base.raw = '"\\\\' + octal + '"';
      base.note = `ASCII ${n} → 八进制 ${octal}`;
    } else {
      const hex = n.toString(16);
      base.branch = 'hex';
      base.digitText = hex;
      base.digits = [...hex].map((c) => parseInt(c, 16));
      base.raw = '"\\\\u' + hex + '"';
      base.note = `非 ASCII ${n} → \\u${hex}`;
      if (hasPaddedUnicodeBug(n)) {
        base.lossy = true;
        base.note = `码点 U+${n
          .toString(16)
          .toUpperCase()} → \\u${hex}：不足四位且原始编码器不补零，生成的密文在真实浏览器里会语法报错；这里按原始意图补零还原`;
      }
    }
    chars.push(base);
  }
  return chars;
}

/** 编码结果里真正需要注意的警告 */
export function collectWarnings(chars: EncodedChar[]): string[] {
  const warnings: string[] = [];
  const lossy = chars.filter((c) => c.lossy);
  if (lossy.length) {
    const sample = lossy.slice(0, 4).map((c) => `0x${c.code.toString(16)}`).join('、');
    warnings.push(
      `有 ${lossy.length} 个字符（${sample}${lossy.length > 4 ? ' 等' : ''}）在参考实现下会被弄坏：生成的密文语法错误，或执行后与原源码不一致。`,
    );
  }
  return warnings;
}

export function encode(source: string, gv = DEFAULT_GV): EncodeResult {
  const chars = renderPayloadChars(source, gv);
  const warnings = collectWarnings(chars);
  let cipher = '';
  try {
    cipher = jjencode(gv, source);
  } catch (e) {
    warnings.push(`生成密文失败：${(e as Error).message}`);
  }
  return {
    source,
    cipher,
    gv,
    chars,
    warnings,
    lossy: warnings.length > 0,
  };
}
