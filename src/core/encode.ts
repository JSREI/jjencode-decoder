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
 * 判断「这个字符的转义会被下一位吞掉」。
 *
 * jjencode 把每个字符写成一段转义，片段之间用 + 连起来，最终拼成
 * `return"…"` 里的字面量内容。真正的 JS 解析器会按 ECMAScript 规则读
 * 这些转义，而**转义的位数不是固定的**：
 *
 *   - 八进制 `\NN`：最多 3 位，首位 4-7 时最多 2 位。所以 `\11`（制表符）
 *     后面紧跟一个八进制数字，就会被并成 `\11X`，变成一个别的字符；
 *   - `\uHHHH`：原始编码器对 U+0080..U+0FFF 不补零，只写 `\u800`。
 *     这要么在位数为 4 之前遇到非十六进制字符（语法错误），
 *     要么吞掉后面的十六进制数字（`\u800b` 变成 U+800B「耋」）。
 *
 * 注意：DEL(0x7f)、U+0009、U+000D 这类字符本身并没有问题——它们要么走
 * “原样保留”分支，要么写成合法的八进制转义；只有“后面紧跟能延长转义的
 * 数字”时才真的出错。U+000A/U+000D 是例外：源码里本来就不能有裸换行，
 * 那属于输入非法，不是编码器的问题。
 */
function absorptionReason(
  branch: CharBranch,
  digitText: string,
  next: number | null,
): string | null {
  const show = (c: number) =>
    c === 0x0a ? '\\n' : c === 0x0d ? '\\r' : c === 0x09 ? '\\t' : String.fromCharCode(c);
  const isOctalDigit = (c: number | null) => c !== null && c >= 0x30 && c <= 0x37;
  const isHexDigit = (c: number | null) =>
    c !== null &&
    ((c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x66) || (c >= 0x41 && c <= 0x46));

  // 只有 octal / hex 两种分支会生成“位数可变”的转义
  if (branch === 'octal') {
    const maxWidth = digitText[0] <= '3' ? 3 : 2;
    if (digitText.length < maxWidth && isOctalDigit(next)) {
      const merged = digitText + String.fromCharCode(next!);
      return `八进制转义 \\${digitText} 后面紧跟数字 ${show(next!)}，会被并成 \\${merged}，还原成 U+${parseInt(merged, 8).toString(16).toUpperCase()}`;
    }
    return null;
  }

  if (branch === 'hex' && digitText.length < 4) {
    // U+0080..U+0FFF 少写前导零
    if (isHexDigit(next)) {
      const merged = digitText + String.fromCharCode(next!);
      return `\\u${digitText} 少写前导零（U+0080..U+0FFF 的已知缺陷），后面的十六进制数字 ${show(
        next!,
      )} 会被并进来，变成 U+${parseInt(merged, 16).toString(16).toUpperCase()}`;
    }
    return `\\u${digitText} 少写前导零（U+0080..U+0FFF 的已知缺陷），真实浏览器会报 Invalid Unicode escape sequence`;
  }

  return null;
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
    }

    // 有损判定放在分支之后：要看这一位的转义会不会被下一位吞掉
    const nextCode = i + 1 < source.length ? source.charCodeAt(i + 1) : null;
    const absorbed = absorptionReason(base.branch, base.digitText, nextCode);
    if (absorbed) {
      base.lossy = true;
      base.note = absorbed;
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
    const sample = lossy
      .slice(0, 4)
      .map((c) => `U+${c.code.toString(16).toUpperCase().padStart(4, '0')}`)
      .join('、');
    warnings.push(
      `有 ${lossy.length} 个字符（${sample}${lossy.length > 4 ? ' 等' : ''}）在参考实现下会失真：转义被相邻数字并位，或补零后语法报错；执行这段密文得不到原源码。`,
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
