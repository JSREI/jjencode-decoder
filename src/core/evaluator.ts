/**
 * 受限表达式求值器（MiniEval）。
 *
 * 目的：还原 jjencode 的引导段与字典，解码 payload，**但不执行任何来自输入的代码**。
 *
 * 它只认识 jjencode 及其变体用到的极小子集：
 *   字面量 / 标识符 / 数组成员 / 对象成员 / +=拼接 / 一元运算 / 自增自减 / 赋值 / 数组与对象字面量。
 * 一旦遇到函数调用、new、循环、条件、函数字面量等“可能是任意代码”的结构，就抛错，
 * 由调用方转成“这不是标准 jjencode”的诊断，而不是去执行它。
 */

import type { Node } from 'acorn';

export type MiniValue =
  | { t: 'undefined' }
  | { t: 'null' }
  | { t: 'number'; v: number }
  | { t: 'string'; v: string }
  | { t: 'boolean'; v: boolean }
  | { t: 'array'; items: MiniValue[] }
  | { t: 'object'; props: Map<string, MiniValue> }
  | { t: 'builtin'; name: string };

export const UNDEFINED: MiniValue = { t: 'undefined' };
export const NULL_VALUE: MiniValue = { t: 'null' };
export const TRUE: MiniValue = { t: 'boolean', v: true };
export const FALSE: MiniValue = { t: 'boolean', v: false };

export class MiniEvalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MiniEvalError';
  }
}

export interface MiniEvalOptions {
  /** 最大求值步数，防止病态输入把浏览器拖死 */
  budget?: number;
}

function num(v: number): MiniValue {
  return { t: 'number', v };
}
function str(v: string): MiniValue {
  return { t: 'string', v };
}

/** JS 的 ToString（我们的小值域） */
export function toStringValue(value: MiniValue): string {
  switch (value.t) {
    case 'undefined':
      return 'undefined';
    case 'null':
      return 'null';
    case 'number':
      return String(value.v);
    case 'string':
      return value.v;
    case 'boolean':
      return value.v ? 'true' : 'false';
    case 'array':
      return value.items.map((item) => toPrimitiveString(item)).join(',');
    case 'object':
      return '[object Object]';
    case 'builtin':
      return `[${value.name}]`;
  }
}

/** 数组元素转字符串时 null / undefined 变成空串 */
function toPrimitiveString(value: MiniValue): string {
  if (value.t === 'undefined' || value.t === 'null') return '';
  return toStringValue(value);
}

/** JS 的 ToNumber（我们的小值域） */
export function toNumberValue(value: MiniValue): number {
  switch (value.t) {
    case 'undefined':
      return NaN;
    case 'null':
      return 0;
    case 'number':
      return value.v;
    case 'string':
      return value.v.trim() === '' ? 0 : Number(value.v);
    case 'boolean':
      return value.v ? 1 : 0;
    case 'array':
      return toNumberValue(str(toPrimitiveString(value)));
    case 'object':
      return NaN;
    case 'builtin':
      return NaN;
  }
}

/** JS 的 ToBoolean（我们的小值域） */
export function isTruthy(value: MiniValue): boolean {
  switch (value.t) {
    case 'undefined':
    case 'null':
      return false;
    case 'number':
      return value.v !== 0 && !Number.isNaN(value.v);
    case 'string':
      return value.v !== '';
    case 'boolean':
      return value.v;
    case 'array':
    case 'object':
    case 'builtin':
      return true;
  }
}

/** 给 UI 用的值展示 */
export function displayValue(value: MiniValue, max = 40): string {
  switch (value.t) {
    case 'string': {
      if (value.v.length <= max) return value.v;
      return value.v.slice(0, max) + '…';
    }
    case 'number':
      return String(value.v);
    case 'boolean':
      return value.v ? 'true' : 'false';
    case 'undefined':
      return 'undefined';
    case 'null':
      return 'null';
    case 'array':
      return '[' + value.items.map((item) => displayValue(item, 12)).join(', ') + ']';
    case 'object':
      return '[object Object]';
    case 'builtin':
      return value.name;
  }
}

/** 把对象 / 数组 / 基本值都转成“属性键”字符串 */
function toPropertyKey(value: MiniValue): string {
  if (value.t === 'string' || value.t === 'number' || value.t === 'boolean') {
    return toStringValue(value);
  }
  if (value.t === 'undefined' || value.t === 'null') {
    throw new MiniEvalError('不能用 undefined / null 做属性键');
  }
  return toStringValue(value);
}

const BUILTINS = new Map<string, MiniValue>([
  ['Number', { t: 'builtin', name: 'Number' }],
  ['String', { t: 'builtin', name: 'String' }],
  ['Boolean', { t: 'builtin', name: 'Boolean' }],
  ['Object', { t: 'builtin', name: 'Object' }],
  ['Array', { t: 'builtin', name: 'Array' }],
  ['Function', { t: 'builtin', name: 'Function' }],
]);

export class MiniEvaluator {
  private scope = new Map<string, MiniValue>();
  private steps = 0;
  private readonly budget: number;
  /** 需要记录求值结果的节点（按节点引用匹配） */
  private watched = new Set<Node>();
  /** 被 watch 的节点 -> 求值结果 */
  readonly observed = new Map<Node, MiniValue>();

  constructor(options: MiniEvalOptions = {}) {
    this.budget = options.budget ?? 100_000;
  }

  /** 登记一批节点，之后求值它们时会记录结果 */
  watch(nodes: Node[]): void {
    for (const node of nodes) this.watched.add(node);
  }

  /** 当前作用域快照（只读用途，例如展示字典） */
  snapshot(): Map<string, MiniValue> {
    return new Map(this.scope);
  }

  lookup(name: string): MiniValue {
    if (this.scope.has(name)) return this.scope.get(name)!;
    const builtin = BUILTINS.get(name);
    if (builtin) return builtin;
    throw new MiniEvalError(`引用了未定义的标识符 ${name}`);
  }

  isDefined(name: string): boolean {
    return this.scope.has(name) || BUILTINS.has(name);
  }

  private tick(): void {
    this.steps++;
    if (this.steps > this.budget) {
      throw new MiniEvalError('表达式过于复杂，已停止静态求值');
    }
  }

  /** 求值一条语句（只允许表达式语句与变量声明） */
  evalStatement(node: Node): MiniValue {
    this.tick();
    const n = node as Node & { type: string; expression?: Node; declarations?: Node[] };
    switch (n.type) {
      case 'ExpressionStatement':
        return this.evalExpression(n.expression!);
      case 'VariableDeclaration': {
        let last: MiniValue = UNDEFINED;
        for (const decl of n.declarations ?? []) {
          const d = decl as Node & { id?: Node; init?: Node | null };
          if (d.id && (d.id as Node & { type: string }).type === 'Identifier') {
            const name = ((d.id as Node) as Node & { name: string }).name;
            last = d.init ? this.evalExpression(d.init) : UNDEFINED;
            this.scope.set(name, last);
          } else {
            throw new MiniEvalError('变量声明的目标不是简单标识符');
          }
        }
        return last;
      }
      case 'EmptyStatement':
        return UNDEFINED;
      default:
        throw new MiniEvalError(`不支持的语句类型 ${n.type}`);
    }
  }

  /** 求值表达式 */
  evalExpression(node: Node): MiniValue {
    this.tick();
    const value = this.evalExpressionCore(node);
    if (this.watched.has(node)) this.observed.set(node, value);
    return value;
  }

  private evalExpressionCore(node: Node): MiniValue {
    const n = node as Node & {
      type: string;
      [key: string]: unknown;
    };

    switch (n.type) {
      case 'Literal': {
        const raw = (n as unknown as { raw?: string; value?: unknown }).raw ?? '';
        const value = (n as unknown as { value?: unknown }).value;
        if (typeof value === 'string') return str(value);
        if (typeof value === 'number') return num(value);
        if (typeof value === 'boolean') return { t: 'boolean', v: value };
        if (value === null) return NULL_VALUE;
        if (typeof value === 'bigint') return num(Number(value));
        if (raw.startsWith('/')) throw new MiniEvalError('不支持正则字面量');
        // acorn 的 regex 字面量 value 是 RegExp
        throw new MiniEvalError('不支持的字面量');
      }
      case 'Identifier':
        return this.lookup((n as unknown as { name: string }).name);
      case 'UnaryExpression':
        return this.evalUnary(n as unknown as UnaryNode);
      case 'BinaryExpression':
        return this.evalBinary(n as unknown as BinaryNode);
      case 'UpdateExpression':
        return this.evalUpdate(n as unknown as UpdateNode);
      case 'AssignmentExpression':
        return this.evalAssignment(n as unknown as AssignmentNode);
      case 'ArrayExpression': {
        const elements = (n as unknown as { elements: (Node | null)[] }).elements;
        return {
          t: 'array',
          items: elements.map((el) => (el ? this.evalExpression(el) : UNDEFINED)),
        };
      }
      case 'ObjectExpression': {
        const props = (n as unknown as { properties: Node[] }).properties;
        const out = new Map<string, MiniValue>();
        for (const propNode of props) {
          const prop = propNode as Node & {
            type: string;
            key?: Node;
            value?: Node;
            computed?: boolean;
            shorthand?: boolean;
          };
          if (prop.type !== 'Property') throw new MiniEvalError('对象里只支持普通属性');
          const keyNode = prop.key!;
          let key: string;
          if (prop.computed) {
            key = toPropertyKey(this.evalExpression(keyNode));
          } else if ((keyNode as Node & { type: string }).type === 'Identifier') {
            key = (keyNode as unknown as { name: string }).name;
          } else if ((keyNode as Node & { type: string }).type === 'Literal') {
            key = String((keyNode as unknown as { value: unknown }).value);
          } else {
            throw new MiniEvalError('不支持的属性名');
          }
          const value = prop.shorthand ? this.lookup(key) : this.evalExpression(prop.value!);
          out.set(key, value);
        }
        return { t: 'object', props: out };
      }
      case 'MemberExpression':
        return this.evalMember(n as unknown as MemberNode);
      case 'SequenceExpression': {
        const exprs = (n as unknown as { expressions: Node[] }).expressions;
        let last: MiniValue = UNDEFINED;
        for (const expr of exprs) last = this.evalExpression(expr);
        return last;
      }
      case 'ConditionalExpression': {
        const c = n as unknown as { test: Node; consequent: Node; alternate: Node };
        return isTruthy(this.evalExpression(c.test))
          ? this.evalExpression(c.consequent)
          : this.evalExpression(c.alternate);
      }
      default:
        throw new MiniEvalError(`不支持的表达式类型 ${n.type}`);
    }
  }

  private evalUnary(n: UnaryNode): MiniValue {
    switch (n.operator) {
      case '!':
        return isTruthy(this.evalExpression(n.argument)) ? FALSE : TRUE;
      case '~':
        return num(~toNumberValue(this.evalExpression(n.argument)));
      case '-':
        return num(-toNumberValue(this.evalExpression(n.argument)));
      case '+':
        return num(toNumberValue(this.evalExpression(n.argument)));
      case 'void':
        this.evalExpression(n.argument);
        return UNDEFINED;
      case 'typeof': {
        const arg = n.argument as Node & { type: string; name?: string };
        if (arg.type === 'Identifier' && !this.isDefined(arg.name!)) return str('undefined');
        const value = this.evalExpression(n.argument);
        switch (value.t) {
          case 'undefined':
            return str('undefined');
          case 'string':
            return str('string');
          case 'number':
            return str('number');
          case 'boolean':
            return str('boolean');
          case 'builtin':
            return str('function');
          default:
            return str('object');
        }
      }
      default:
        throw new MiniEvalError(`不支持的一元运算符 ${n.operator}`);
    }
  }

  private evalBinary(n: BinaryNode): MiniValue {
    switch (n.operator) {
      case '+': {
        const left = this.evalExpression(n.left);
        const right = this.evalExpression(n.right);
        if (left.t === 'string' || right.t === 'string') {
          return str(toStringValue(left) + toStringValue(right));
        }
        if (left.t === 'builtin' || right.t === 'builtin') {
          throw new MiniEvalError('不支持对内置对象做加法');
        }
        return num(toNumberValue(left) + toNumberValue(right));
      }
      case '-':
        return num(toNumberValue(this.evalExpression(n.left)) - toNumberValue(this.evalExpression(n.right)));
      case '*':
        return num(toNumberValue(this.evalExpression(n.left)) * toNumberValue(this.evalExpression(n.right)));
      case '/':
        return num(toNumberValue(this.evalExpression(n.left)) / toNumberValue(this.evalExpression(n.right)));
      case '==':
      case '===':
      case '!=':
      case '!==':
        throw new MiniEvalError('不支持比较运算（标准 jjencode 不使用）');
      default:
        throw new MiniEvalError(`不支持的二元运算符 ${n.operator}`);
    }
  }

  private readTarget(node: Node): { get: () => MiniValue; set: (v: MiniValue) => void } {
    const n = node as Node & {
      type: string;
      name?: string;
      object?: Node;
      property?: Node;
      computed?: boolean;
    };
    if (n.type === 'Identifier') {
      const name = n.name!;
      return {
        get: () => this.lookup(name),
        set: (v) => this.scope.set(name, v),
      };
    }
    if (n.type === 'MemberExpression') {
      const objectNode = n.object!;
      const keyNode = n.property!;
      const computed = n.computed;
      return {
        get: () => {
          const obj = this.evalExpression(objectNode);
          const key = computed
            ? toPropertyKey(this.evalExpression(keyNode))
            : ((keyNode as unknown as { name?: string; value?: unknown }).name ??
              String((keyNode as unknown as { value?: unknown }).value));
          return this.getProperty(obj, key);
        },
        set: (v) => {
          const obj = this.evalExpression(objectNode);
          const key = computed
            ? toPropertyKey(this.evalExpression(keyNode))
            : ((keyNode as unknown as { name?: string; value?: unknown }).name ??
              String((keyNode as unknown as { value?: unknown }).value));
          this.setProperty(obj, key, v);
        },
      };
    }
    throw new MiniEvalError('赋值目标不支持');
  }

  private evalUpdate(n: UpdateNode): MiniValue {
    const ref = this.readTarget(n.argument);
    const old = toNumberValue(ref.get());
    const next = n.operator === '++' ? old + 1 : old - 1;
    ref.set(num(next));
    return num(n.prefix ? next : old);
  }

  private evalAssignment(n: AssignmentNode): MiniValue {
    if (n.operator !== '=') throw new MiniEvalError(`不支持的赋值运算符 ${n.operator}`);
    const ref = this.readTarget(n.left);
    const value = this.evalExpression(n.right);
    ref.set(value);
    return value;
  }

  private evalMember(n: MemberNode): MiniValue {
    const obj = this.evalExpression(n.object);
    const key = n.computed
      ? toPropertyKey(this.evalExpression(n.property))
      : ((n.property as unknown as { name?: string; value?: unknown }).name ??
        String((n.property as unknown as { value?: unknown }).value));
    return this.getProperty(obj, key);
  }

  private getProperty(obj: MiniValue, key: string): MiniValue {
    switch (obj.t) {
      case 'string': {
        if (key === 'length') return num(obj.v.length);
        if (key === 'constructor') return { t: 'builtin', name: 'String' };
        const index = Number(key);
        if (Number.isInteger(index)) {
          const ch = obj.v[index];
          return ch === undefined ? UNDEFINED : str(ch);
        }
        return UNDEFINED;
      }
      case 'number':
        if (key === 'constructor') return { t: 'builtin', name: 'Number' };
        if (key === 'toString') throw new MiniEvalError('不支持调用方法');
        return UNDEFINED;
      case 'boolean':
        if (key === 'constructor') return { t: 'builtin', name: 'Boolean' };
        return UNDEFINED;
      case 'array': {
        if (key === 'length') return num(obj.items.length);
        if (key === 'constructor') return { t: 'builtin', name: 'Array' };
        const index = Number(key);
        if (Number.isInteger(index)) {
          return obj.items[index] ?? UNDEFINED;
        }
        return UNDEFINED;
      }
      case 'object':
        if (key === 'constructor') return { t: 'builtin', name: 'Object' };
        return obj.props.get(key) ?? UNDEFINED;
      case 'builtin':
        if (key === 'constructor') return { t: 'builtin', name: 'Function' };
        return UNDEFINED;
      case 'undefined':
      case 'null':
        throw new MiniEvalError(`对 ${obj.t} 读属性会抛出 TypeError`);
    }
  }

  private setProperty(obj: MiniValue, key: string, value: MiniValue): void {
    if (obj.t === 'object') {
      obj.props.set(key, value);
      return;
    }
    if (obj.t === 'array') {
      const index = Number(key);
      if (Number.isInteger(index) && index >= 0) {
        obj.items[index] = value;
        return;
      }
      if (key === 'length') throw new MiniEvalError('不支持写数组 length');
      return;
    }
    throw new MiniEvalError(`不能给 ${obj.t} 写属性`);
  }
}

interface UnaryNode extends Node {
  operator: string;
  argument: Node;
}
interface BinaryNode extends Node {
  operator: string;
  left: Node;
  right: Node;
}
interface UpdateNode extends Node {
  operator: string;
  argument: Node;
  prefix: boolean;
}
interface AssignmentNode extends Node {
  operator: string;
  left: Node;
  right: Node;
}
interface MemberNode extends Node {
  object: Node;
  property: Node;
  computed: boolean;
}
