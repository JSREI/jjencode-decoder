/** 分析结果的数据结构。UI 只消费这里的快照，不再实时跑算法。 */

export type StageKind =
  | 'init' // $=~[]
  | 'dict' // 16 格字典
  | 'constructor' // 拼出 constructor
  | 'return' // 拼出 return
  | 'function' // 拿到 Function
  | 'payload' // 字符码 payload
  | 'execute'; // 两次调用

export interface StageTerm {
  /** 这一项的密文原文 */
  raw: string;
  /** 求值结果（字符串化） */
  value: string;
  /** 对作用域的影响，例如 $._$ = "o" */
  effect?: string;
  start: number;
  end: number;
}

export interface Stage {
  id: string;
  kind: StageKind;
  title: string;
  /** 密文原文（过长时由 UI 截断） */
  code: string;
  start: number;
  end: number;
  /** 这一步的求值结果 */
  result: string;
  /** + 链拆开的每一项；纯 dict 段没有 */
  terms?: StageTerm[];
  note: string;
}

export interface DictEntry {
  key: string;
  /** 0..15 */
  digit: number;
  /** 0-9 / a-f */
  label: string;
  /** 取值后的字符串 */
  value: string;
  /** 值来自哪种表达式 */
  derivation: string;
  start: number;
  end: number;
}

export type PieceKind = 'literal' | 'dict' | 'derived';

export interface PayloadPiece {
  /** 在密文里的原文 */
  raw: string;
  /** 求值出的字符串片段 */
  value: string;
  kind: PieceKind;
  /** 简短说明 */
  note: string;
  /** 密文偏移 */
  start: number;
  end: number;
  /** 在 payload 转义串里的起止（body 字符串坐标） */
  bodyStart: number;
  bodyEnd: number;
}

export interface DecodedChar {
  /** 在还原源码中的 UTF-16 下标 */
  index: number;
  /** 字符码 */
  code: number;
  /** 还原出的字符（代理对组合后） */
  char: string;
  /** 展示用：不可打印字符显示成 \xNN */
  display: string;
  /** 是否代理项（emoji 等） */
  surrogate: boolean;
  /** payload 里的转义写法，例如 \141 / \u4e2d / 原样字符 */
  escape: string;
  /** 该字符对应的密文片段 */
  raw: string;
  start: number;
  end: number;
  /** 编码分支说明：字典 a、八进制 141 等 */
  origin: string;
}

export interface PayloadInfo {
  /** 拼出来的转义串，例如 \141\142 */
  escaped: string;
  /** 两次调用里的内层函数体，例如 return"\141" */
  innerBody: string;
  /** 还原出的源码 */
  source: string;
  pieces: PayloadPiece[];
  chars: DecodedChar[];
  /** 第一个 payload 片段在密文中的起止 */
  start: number;
  end: number;
}

export interface Analysis {
  ok: boolean;
  /** 用户输入 */
  input: string;
  /** 全局变量名 */
  gv: string;
  /** 是否匹配标准 jjencode 结构 */
  canonical: boolean;
  stages: Stage[];
  dict: DictEntry[];
  payload: PayloadInfo | null;
  /** 还原出的源码 */
  source: string;
  /** 还原结果是否是合法 JS */
  sourceParses: boolean;
  warnings: string[];
  error?: string;
  /** 密文总长度 */
  length: number;
}


/** 编码侧：每个字符的分支与密度（重新导出 encode.ts 的类型，方便 UI 统一导入） */
export type { CharBranch, EncodedChar, EncodeResult } from './encode';
