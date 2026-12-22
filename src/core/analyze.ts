/**
 * 分析（“解剖”）一段 jjencode 密文。
 *
 * 全程不执行密文：用 acorn 解析成 AST，再用受限求值器（./evaluator.ts）重放
 * 「字典 → constructor → return → Function → payload」这条链，最后把 payload
 * 当字符串字面量按 JS 转义规则解析回源码。
 */

import { parse } from 'acorn';
import type { Node } from 'acorn';
import { MiniEvaluator, MiniEvalError, displayValue, toStringValue, UNDEFINED, type MiniValue } from './evaluator';
import { parseStringContent, isHighSurrogate, isLowSurrogate } from './stringLiteral';
import { KEY_TABLE } from './encode';
import type {
  Analysis,
  DecodedChar,
  DictEntry,
  PayloadInfo,
  PayloadPiece,
  PieceKind,
  Stage,
  StageTerm,
} from './types';

/** acorn 节点：只依赖少量字段 */
type AnyNode = {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
};

/** acorn 的可选字段访问 */
function node(value: unknown): AnyNode {
  return value as AnyNode;
}

function nameOf(value: unknown): string {
  const n = node(value);
  return (n as AnyNode & { name?: string }).name ?? '';
}

function propertyName(memberNode: AnyNode): string {
  if (memberNode.computed) {
    const prop = node(memberNode.property);
    const value = (prop as AnyNode & { value?: unknown }).value;
    return value === undefined ? '' : String(value);
  }
  return nameOf(memberNode.property);
}

function isMemberOf(memberNode: AnyNode, objectName: string): boolean {
  return (
    memberNode.type === 'MemberExpression' &&
    node(memberNode.object).type === 'Identifier' &&
    nameOf(memberNode.object) === objectName
  );
}

/** 把左结合的 a+b+c 展平成 [a,b,c] */
function flattenAddChain(expr: AnyNode): AnyNode[] {
  if (expr.type === 'BinaryExpression' && expr.operator === '+') {
    return [...flattenAddChain(node(expr.left)), ...flattenAddChain(node(expr.right))];
  }
  return [expr];
}

/** 收集表达式里对 gv 属性的赋值目标（用于展示副作用） */
function collectAssignments(expr: AnyNode, gv: string): string[] {
  const out: string[] = [];
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const x = node(value);
    if (x.type === 'AssignmentExpression' && isMemberOf(node(x.left), gv)) {
      out.push(propertyName(node(x.left)));
    }
    for (const key of Object.keys(x)) {
      if (key === 'start' || key === 'end' || key === 'type') continue;
      visit((x as Record<string, unknown>)[key]);
    }
  };
  visit(expr);
  return out;
}

function readProp(value: MiniValue | undefined, property: string): MiniValue {
  if (!value) return UNDEFINED;
  if (value.t === 'object') return value.props.get(property) ?? UNDEFINED;
  if (value.t === 'array') {
    const index = Number(property);
    return Number.isInteger(index) ? (value.items[index] ?? UNDEFINED) : UNDEFINED;
  }
  return UNDEFINED;
}

function clip(text: string, max = 120): string {
  const oneLine = text.replace(/\s+/g, ' ');
  return oneLine.length > max ? oneLine.slice(0, max) + '…' : oneLine;
}

function quote(text: string, max = 40): string {
  const body = text.length > max ? text.slice(0, max) + '…' : text;
  return JSON.stringify(body);
}

/** 判断一段源码是否是合法 JS（宽容 return、await 等上下文写法） */
export function isParsableSource(source: string): boolean {
  try {
    parse(source, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * 字典里字母槽（a-f）的来源。
 *
 * 标准实现在同一个对象字面量里“边自增边取值”，所以某个字母到底来自哪个字符串、
 * 哪个下标，不能靠“值里含有这个字母”去猜（'f' 同时出现在 "false" 和 "[object Object]" 里）。
 * 这里按书写顺序重走一遍：数字槽消耗一次 ++gv，字母槽按下标读取当前 gv。
 */
function describeLetterSources(prefixNode: AnyNode | undefined, gv: string, dictSize: number): string[] {
  const out: string[] = [];
  // `gv=~[]` 之后 gv 是 -1；先加后用，所以第一个 ++gv 得到 0
  let current = -1;
  for (let i = 0; i < dictSize; i++) {
    const prop = prefixNode ? (prefixNode.properties as AnyNode[] | undefined)?.[i] : undefined;
    const valueNode = prop ? node(prop.value) : undefined;
    if (valueNode && valueNode.type === 'UpdateExpression') {
      current += 1;
      out.push(`++${gv} → ${current}`);
      continue;
    }
    const base = valueNode ? describeIndexBase(valueNode, gv) : null;
    out.push(base ? `${base}[${current}]` : '来源未知');
  }
  return out;
}

/** 字母槽的右值形如 某串[gv]，把“某串”归结成可读写法 */
function describeIndexBase(valueNode: AnyNode, gv: string): string | null {
  if (valueNode.type !== 'MemberExpression' || !valueNode.computed) return null;
  return describeStringBase(node(valueNode.object), gv);
}

/** 把一个“字符串表达式”归结成可读写法 */
function describeStringBase(objNode: AnyNode, gv: string): string | null {
  if (objNode.type === 'BinaryExpression' && objNode.operator === '+') {
    const left = node(objNode.left);
    const right = node(objNode.right);
    // 形如 (![]+"") / ({}+"") / (gv[gv]+"") / (gv+"")，右侧是空串
    if (right.type === 'Literal' && right.value === '') {
      const operand = describeStringOperand(left, gv);
      return operand ? `${operand}+""` : null;
    }
    return `${describeStringBase(left, gv) ?? '?'} + ${describeStringBase(right, gv) ?? '?'}`;
  }
  return null;
}

function describeStringOperand(operand: AnyNode, gv: string): string | null {
  if (operand.type === 'UnaryExpression' && operand.operator === '!') {
    const arg = node(operand.argument);
    if (arg.type === 'ArrayExpression') return '(![])';
    if (arg.type === 'Literal' && arg.value === '') return '(!"")';
    return `(!${arg.type})`;
  }
  if (operand.type === 'ObjectExpression') return '({})';
  if (operand.type === 'Identifier' && operand.name === gv) return gv;
  if (
    operand.type === 'MemberExpression' &&
    node(operand.object).type === 'Identifier' &&
    node(operand.object).name === gv
  ) {
    return `${gv}[${gv}]`;
  }
  return null;
}

function buildDict(dictValue: MiniValue, dictObjectNode: AnyNode | undefined, gv: string): DictEntry[] {
  if (dictValue.t !== 'object') return [];
  const sources = describeLetterSources(dictObjectNode, gv, dictValue.props.size);
  // 前面 `gv=~[]` 已经把 gv 变成 -1，第一个 ++gv 得到 0
  const entries: DictEntry[] = [];
  let i = 0;
  dictValue.props.forEach((value, key) => {
    const text = toStringValue(value);
    const derivation = sources[i] ?? '来源未知';
    entries.push({
      key,
      label: text,
      digit: /^[0-9a-f]$/.test(text) ? parseInt(text, 16) : -1,
      value: text,
      derivation,
      start: 0,
      end: 0,
    });
    i += 1;
  });
  return entries;
}

const STAGE_TITLES: Record<Stage['kind'], string> = {
  init: '让变量变成 -1',
  dict: '造出 16 格字典',
  constructor: '拼出 constructor',
  return: '拼出 return',
  function: '拿到 Function',
  payload: '字符码 payload',
  execute: '两次 Function 调用',
};

const STAGE_NOTES: Partial<Record<Stage['kind'], string>> = {
  constructor: '用字符串下标一位一位拼出 "constructor"，顺手把用到的字母留在属性里备用。',
  return: '用同样的办法拼出第二个关键字 "return"。',
  function: '0 的 constructor 是 Number，Number 的 constructor 就是 Function——于是拿到了能构造函数的构造函数。',
};

function classifyAssignment(expr: AnyNode): Stage['kind'] {
  if (expr.type !== 'AssignmentExpression') return 'payload';
  const left = node(expr.left);
  if (left.type === 'Identifier') return 'init';
  if (left.type === 'MemberExpression') {
    const prop = propertyName(left);
    if (prop === '$') return 'function';
    if (prop === '$$') return 'return';
    if (prop === '$_') return 'constructor';
  }
  return 'payload';
}

export function analyze(input: string): Analysis {
  const text = input.trim();
  const base: Analysis = {
    ok: false,
    input,
    gv: '$',
    canonical: false,
    stages: [],
    dict: [],
    payload: null,
    source: '',
    sourceParses: false,
    warnings: [],
    length: text.length,
  };

  if (!text) return { ...base, error: '还没有输入密文。' };
  if (text.length > 200_000) return { ...base, error: '密文超过 20 万个字符，请分段处理。' };

  let program: { body: AnyNode[] };
  try {
    program = parse(text, { ecmaVersion: 'latest' }) as unknown as { body: AnyNode[] };
  } catch (e) {
    const err = e as Error & { loc?: { line: number; column: number } };
    const where = err.loc ? `（第 ${err.loc.line} 行第 ${err.loc.column + 1} 列）` : '';
    return {
      ...base,
      error: `这不是合法的 JS${where}：${err.message}。jjencode 密文整体是一条可执行的 JS 语句串。`,
    };
  }

  if (program.body.length < 3) {
    return { ...base, error: '内容太短，不像标准 jjencode 密文（完整密文有 6 条语句左右）。' };
  }

  // 1. 全局变量名
  const firstStmt = program.body[0];
  const firstExpr = node((firstStmt as AnyNode)?.expression);
  if (!firstExpr || firstExpr.type !== 'AssignmentExpression' || node(firstExpr.left).type !== 'Identifier') {
    return { ...base, error: '第一条语句应当形如 `gv=~[]`：把全局变量名指向 -1。' };
  }
  const gv = nameOf(firstExpr.left);
  base.gv = gv;

  const evaluator = new MiniEvaluator({
    budget: Math.min(2_000_000, Math.max(200_000, text.length * 500)),
  });
  const stages: Stage[] = [];
  const warnings: string[] = [];

  try {
    // 2. gv=~[]
    evaluator.evalStatement(firstStmt as unknown as Node);
    stages.push({
      id: 'init',
      kind: 'init',
      title: STAGE_TITLES.init,
      code: clip(text.slice(firstExpr.start, firstExpr.end), 160),
      start: firstExpr.start,
      end: firstExpr.end,
      result: `${gv} = ${displayValue(evaluator.lookup(gv))}`,
      note: '空数组转成数字是 0，~0 = -1。于是这个“全局变量”先变成了一个数字。',
    });

    // 3. 字典
    const dictStmt = program.body[1];
    const dictExpr = node((dictStmt as AnyNode).expression);
    if (
      dictExpr.type !== 'AssignmentExpression' ||
      node(dictExpr.left).type !== 'Identifier' ||
      node(dictExpr.right).type !== 'ObjectExpression'
    ) {
      throw new MiniEvalError('第二条语句应当是 `gv={...}`：那 16 格字典。');
    }
    evaluator.evalStatement(dictStmt as unknown as Node);
    const dictValue = evaluator.lookup(gv);
    const dict = buildDict(dictValue, node(dictExpr.right), gv);
    for (const prop of node(dictExpr.right).properties as AnyNode[]) {
      const keyNode = node(prop.key);
      const name =
        keyNode.type === 'Identifier'
          ? nameOf(keyNode)
          : String((keyNode as AnyNode & { value?: unknown }).value ?? '');
      const entry = dict.find((d) => d.key === name);
      if (entry) {
        entry.start = prop.start;
        entry.end = prop.end;
      }
    }
    stages.push({
      id: 'dict',
      kind: 'dict',
      title: STAGE_TITLES.dict,
      code: clip(text.slice(node(dictExpr.right).start, node(dictExpr.right).end), 240),
      start: node(dictExpr.right).start,
      end: node(dictExpr.right).end,
      result: `${dict.length} 项：数字 0-9 + 字母 a-f`,
      note:
        '属性按书写顺序求值。每遇到一个 `++' +
        gv +
        '` 就把 ' +
        gv +
        ' 加一，于是数字槽自动排成 0-9；字母槽则从现成的字符串里按下标取出。',
    });

    // 4. 中间语句：constructor → return → Function
    const lastIndex = program.body.length - 1;
    for (let i = 2; i < lastIndex; i++) {
      const stmt = program.body[i];
      const expr = node((stmt as AnyNode).expression);
      const kind = classifyAssignment(expr);
      if (expr.type !== 'AssignmentExpression') {
        throw new MiniEvalError(`第 ${i + 1} 条语句不是赋值，标准密文这里应当继续给 ${gv} 写属性。`);
      }
      const operands =
        node(expr.right).type === 'BinaryExpression' && node(expr.right).operator === '+'
          ? flattenAddChain(node(expr.right))
          : [node(expr.right)];

      evaluator.watch(operands as unknown as Node[]);
      evaluator.evalStatement(stmt as unknown as Node);
      const terms: StageTerm[] = operands.map((operand) => {
        const value = evaluator.observed.get(operand as unknown as Node);
        const effects = collectAssignments(operand, gv).map((property) => {
          const target = readProp(evaluator.lookup(gv), property);
          return `${gv}.${property} = ${quote(toStringValue(target), 30)}`;
        });
        return {
          raw: clip(text.slice(operand.start, operand.end), 80),
          value: value ? quote(displayValue(value, 60), 60) : '',
          effect: effects.join('；') || undefined,
          start: operand.start,
          end: operand.end,
        };
      });

      stages.push({
        id: `stage-${i}`,
        kind,
        title: STAGE_TITLES[kind],
        code: clip(text.slice(expr.start, expr.end), 240),
        start: expr.start,
        end: expr.end,
        result: describeTarget(evaluator, gv, kind),
        terms,
        note: STAGE_NOTES[kind] ?? '',
      });
    }

    // 5. 执行链 `gv.$( gv.$( chain )() )()`
    const lastStmt = program.body[lastIndex];
    const lastExpr = node((lastStmt as AnyNode).expression);
    if (lastExpr.type !== 'CallExpression' || (lastExpr.arguments as AnyNode[]).length !== 0) {
      throw new MiniEvalError('最后一条语句应当以 `...();` 结尾：那是两次 Function 调用。');
    }
    const outerCallee = node(lastExpr.callee);
    if (outerCallee.type !== 'CallExpression' || (outerCallee.arguments as AnyNode[]).length !== 1) {
      throw new MiniEvalError('执行链结构不认识：期望 `gv.$( gv.$( ... )() )()`。');
    }
    const midCall = node((outerCallee.arguments as AnyNode[])[0]);
    if (midCall.type !== 'CallExpression' || (midCall.arguments as AnyNode[]).length !== 0) {
      throw new MiniEvalError('执行链结构不认识：内层调用后面应当紧跟 `()`。');
    }
    const innerCall = node(midCall.callee);
    if (innerCall.type !== 'CallExpression' || (innerCall.arguments as AnyNode[]).length !== 1) {
      throw new MiniEvalError('执行链结构不认识：内层应当有一个字符串参数。');
    }
    const chain = node((innerCall.arguments as AnyNode[])[0]);
    if (chain.type !== 'BinaryExpression' || chain.operator !== '+') {
      throw new MiniEvalError('payload 应当由一串 `+` 拼接起来。');
    }

    // 6. 逐个 operand 求值（这一步只算字符串拼接，不会执行用户代码）
    const operands = flattenAddChain(chain);
    evaluator.watch(operands as unknown as Node[]);
    const values: MiniValue[] = [];
    for (const operand of operands) values.push(evaluator.evalExpression(operand as unknown as Node));
    const parts = values.map((v) => toStringValue(v));

    // 7. 定位外层引号：gv.$$(="return") + "\"" + payload + "\""
    let openIdx = -1;
    let closeIdx = -1;
    if (parts[0] === 'return' && parts[1] === '"') openIdx = 1;
    if (openIdx >= 0) {
      for (let i = parts.length - 1; i > openIdx; i--) {
        if (parts[i] === '"') {
          closeIdx = i;
          break;
        }
      }
    }
    if (openIdx < 0 || closeIdx < 0) {
      throw new MiniEvalError('payload 拼接结构不认识：期望 `gv.$$+"\\""+…+"\\""`。');
    }

    const middle: number[] = [];
    for (let i = openIdx + 1; i < closeIdx; i++) middle.push(i);
    const escaped = middle.map((i) => parts[i]).join('');
    const parsed = parseStringContent(escaped);

    // 8. 片段
    const pieces: PayloadPiece[] = [];
    let cursor = 0;
    for (const i of middle) {
      const operand = operands[i];
      const value = parts[i];
      pieces.push({
        raw: text.slice(operand.start, operand.end),
        value,
        kind: classifyPiece(operand, gv),
        note: describePiece(operand, value, gv),
        start: operand.start,
        end: operand.end,
        bodyStart: cursor,
        bodyEnd: cursor + value.length,
      });
      cursor += value.length;
    }

    // 9. 字符表
    const startOffset = pieces.length ? pieces[0].start : chain.start;
    const endOffset = pieces.length ? pieces[pieces.length - 1].end : chain.end;
    const chars = buildDecodedChars(parsed.tokens, pieces, text, gv);
    const payload: PayloadInfo = {
      escaped,
      innerBody: `return"${escaped}"`,
      source: parsed.value,
      pieces,
      chars,
      start: startOffset,
      end: endOffset,
    };

    stages.push({
      id: 'payload',
      kind: 'payload',
      title: STAGE_TITLES.payload,
      code: clip(text.slice(startOffset, endOffset), 220),
      start: startOffset,
      end: endOffset,
      result: `${chars.length} 个字符`,
      note: '每个字符先变成一段表达式，求值后得到一段转义写法；用 + 拼起来就是内层 Function 的函数体字符串。',
    });

    stages.push({
      id: 'execute',
      kind: 'execute',
      title: STAGE_TITLES.execute,
      code: `${gv}.$(${gv}.$(${gv}.$$+"\\""+…+"\\"")())();`,
      start: lastExpr.start,
      end: lastExpr.end,
      result: `还原源码 ${parsed.value.length} 字符`,
      terms: [
        {
          raw: `第一次 ${gv}.$( "return" + '"' + … + '"' )`,
          value: quote(escaped, 120),
          effect: '得到 payload 转义串',
          start: chain.start,
          end: chain.end,
        },
        {
          raw: `第二次 ${gv}.$( 源码字符串 )`,
          value: quote(parsed.value, 120),
          effect: '把源码当函数体执行',
          start: lastExpr.start,
          end: lastExpr.end,
        },
      ],
      note: '第一次 Function 只是把 `return"…"` 里的转义串求值；第二次 Function 才真正拿到源码并执行。',
    });

    const sourceParses = isParsableSource(parsed.value);
    if (!sourceParses) {
      warnings.push('还原出的源码不是合法 JS：密文可能被裁剪过，或含有未预期的转义。');
    }
    if (parsed.tokens.some((t) => t.kind === 'line-continuation')) {
      warnings.push('payload 里出现了行继续符，按 JS 语义换行会被剔除。');
    }
    if (parsed.tokens.some((t) => t.kind === 'unicode-padded')) {
      warnings.push(
        'payload 里有 \\uA0 这类“少写前导零”的转义：这是原始编码器对 U+0080..U+0FFF 的已知缺陷，密文在真实浏览器里会直接语法报错。这里按原始意图补零还原。',
      );
    }

    return {
      ...base,
      ok: true,
      canonical: true,
      gv,
      stages,
      dict,
      payload,
      source: parsed.value,
      sourceParses,
      warnings,
    };
  } catch (e) {
    const message = e instanceof MiniEvalError ? e.message : (e as Error).message;
    return {
      ...base,
      ok: false,
      canonical: false,
      gv,
      stages,
      warnings,
      error: `结构分析中断：${message}`,
    };
  }
}

/** 这一步之后，被赋值的那个属性现在是什么 */
function describeTarget(evaluator: MiniEvaluator, gv: string, kind: Stage['kind']): string {
  const prop = kind === 'constructor' ? '$_' : kind === 'return' ? '$$' : kind === 'function' ? '$' : '';
  if (!prop) return '';
  const value = readProp(evaluator.lookup(gv), prop);
  return `${gv}.${prop} = ${quote(toStringValue(value), 40)}`;
}

const DICT_KEY_SET = new Set<string>(KEY_TABLE as unknown as string[]);

function classifyPiece(operand: AnyNode, gv: string): PieceKind {
  if (operand.type === 'Literal') {
    return typeof (operand as AnyNode & { value?: unknown }).value === 'string' ? 'literal' : 'derived';
  }
  if (isMemberOf(operand, gv) && !operand.computed) {
    const prop = propertyName(operand);
    // 16 格字典里才有“查字典”这回事；$._, $._$, $.__ 是之前拼 keyword 时留下的字母
    return DICT_KEY_SET.has(prop) ? 'dict' : 'derived';
  }
  return 'derived';
}

function describePiece(operand: AnyNode, value: string, gv: string): string {
  if (operand.type === 'Literal') {
    return value === '\\' ? '一个字面反斜杠，开启转义' : `字面量 ${quote(value, 30)}`;
  }
  if (isMemberOf(operand, gv)) return `${gv}.${propertyName(operand)} → ${quote(value, 30)}`;
  return `表达式求值 → ${quote(value, 30)}`;
}

interface LiteralToken {
  char: string;
  code: number;
  raw: string;
  kind: string;
  start: number;
  end: number;
}

function buildDecodedChars(
  tokens: LiteralToken[],
  pieces: PayloadPiece[],
  cipherText: string,
  gv: string,
): DecodedChar[] {
  // 合并代理对
  const merged: LiteralToken[] = [];
  for (const token of tokens) {
    if (token.kind === 'line-continuation') continue;
    const prev = merged[merged.length - 1];
    if (prev && isLowSurrogate(token.code) && isHighSurrogate(prev.code)) {
      const combined = prev.char + token.char;
      merged[merged.length - 1] = {
        ...prev,
        char: combined,
        code: combined.codePointAt(0)!,
        raw: prev.raw + token.raw,
        end: token.end,
      };
      continue;
    }
    merged.push({ ...token });
  }

  const out: DecodedChar[] = [];
  let index = 0;
  for (const token of merged) {
    const covering = pieces.filter((p) => token.start >= p.bodyStart && token.start < p.bodyEnd);
    const first = covering[0];
    const last = covering[covering.length - 1];
    const raw = first && last ? cipherText.slice(first.start, last.end) : '';
    out.push({
      index,
      code: token.code,
      char: token.char,
      display: displayChar(token.code, token.char),
      surrogate: isHighSurrogate(token.code) || isLowSurrogate(token.code),
      escape: token.raw,
      raw,
      start: first?.start ?? -1,
      end: last?.end ?? -1,
      origin: describeOrigin(token, covering, gv),
    });
    index += token.char.length;
  }
  return out;
}

function describeOrigin(token: LiteralToken, covering: PayloadPiece[], gv: string): string {
  const dictCount = covering.filter((p) => p.kind === 'dict').length;
  const derived = covering.filter((p) => p.kind === 'derived');
  const literals = covering.filter((p) => p.kind === 'literal');

  switch (token.kind) {
    case 'octal':
      return `ASCII ${token.code} → 八进制 ${token.raw.replace(/^\\/, '')}${dictCount ? '（数字位查字典）' : ''}`;
    case 'unicode':
      return `码点 U+${token.code.toString(16).toUpperCase()} → \\u${token.raw.replace(/^\\u/, '')}${
        dictCount ? '（十六进制位查字典）' : ''
      }`;
    case 'unicode-padded':
      return `码点 U+${token.code
        .toString(16)
        .toUpperCase()} → \\u${token.raw.replace(/^\\u/, '')}（原始编码器少写前导零，严格说不是合法 JS）`;
    case 'quoted':
      return '引号 / 反斜杠的转义';
    case 'simple':
      return '控制字符的简写转义';
    case 'plain': {
      if (dictCount === 1 && !derived.length && !literals.length) {
        return `字典 ${covering[0].raw} → ${quote(token.char, 8)}`;
      }
      if (literals.length && !derived.length && !dictCount) return '标点：原样留在字符串里';
      if (derived.length && !dictCount && !literals.length) {
        const piece = derived[0];
        if (piece.raw.includes('._$')) return `${gv}._$ 复用（o）`;
        if (piece.raw.endsWith('.__')) return `${gv}.__ 复用（t）`;
        if (piece.raw.endsWith('._')) return `${gv}._ 复用（u）`;
        if (piece.raw.includes('![]')) return '"false"[2]（l）';
        return '复用之前的字母';
      }
      return '原样字符';
    }
    default:
      return '拼接而成';
  }
}

export function displayChar(code: number, char: string): string {
  if (code < 0x20 || code === 0x7f) return '\\x' + code.toString(16).padStart(2, '0');
  if (isHighSurrogate(code) || isLowSurrogate(code)) return '\\u' + code.toString(16).padStart(4, '0');
  if (char === ' ') return '␠';
  return char;
}
