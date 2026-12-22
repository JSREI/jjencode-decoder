import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/analyze';
import { encode } from '../src/core/encode';

const samples = [
  'alert("Hello, jjencode")',
  'console.log("hi")',
  'var a = 1; a++',
  'if (a > 1) { alert("yes"); }',
  '中文测试',
  'var s = "a\\nb";',
  "function f(){ return 'x'; } f();",
  'a'.repeat(50),
];

describe('analyze 能还原标准 jjencode 密文', () => {
  for (const source of samples) {
    it(`还原 ${JSON.stringify(source)}`, () => {
      const { cipher } = encode(source);
      const result = analyze(cipher);
      expect(result.ok).toBe(true);
      expect(result.error).toBeUndefined();
      expect(result.source).toBe(source);
      expect(result.sourceParses).toBe(true);
    });
  }
});

describe('analyze 的结构信息', () => {
  it('拆出 6 个阶段', () => {
    const { cipher } = encode('alert(1)');
    const result = analyze(cipher);
    expect(result.stages.map((s) => s.kind)).toEqual([
      'init',
      'dict',
      'constructor',
      'return',
      'function',
      'payload',
      'execute',
    ]);
  });

  it('字典是 16 格，值覆盖 0-9 与 a-f', () => {
    const { cipher } = encode('alert(1)');
    const result = analyze(cipher);
    expect(result.dict).toHaveLength(16);
    const values = result.dict.map((d) => d.value);
    for (const ch of '0123456789abcdef') expect(values).toContain(ch);
  });

  it('字符表与源码逐字符对应', () => {
    const { cipher } = encode('a0中 ');
    const result = analyze(cipher);
    expect(result.payload!.chars).toHaveLength(4);
    expect(result.payload!.chars.map((c) => c.char)).toEqual(['a', '0', '中', ' ']);
  });

  it('自定义变量名也能解析', () => {
    const { cipher } = encode('alert(1)', 'encoded');
    const result = analyze(cipher);
    expect(result.ok).toBe(true);
    expect(result.gv).toBe('encoded');
    expect(result.source).toBe('alert(1)');
  });

  it('不执行密文：副作用代码不会真的跑', () => {
    const probe = globalThis as unknown as Record<string, unknown>;
    probe.__jjencode_probe = false;
    const { cipher } = encode('globalThis.__jjencode_probe = true;');
    analyze(cipher);
    expect(probe.__jjencode_probe).toBe(false);
    delete probe.__jjencode_probe;
  });
});

describe('analyze 的失败诊断', () => {
  it('空输入有提示', () => {
    expect(analyze('   ').error).toContain('还没有输入');
  });

  it('非 JS 输入报语法错误', () => {
    const result = analyze('这不是 JS');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/合法的 JS/);
  });

  it('无关的合法 JS 会指出结构不对', () => {
    const result = analyze('var a = 1; console.log(a); function f(){}');
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('随机改写过的密文不会硬解', () => {
    const { cipher } = encode('alert(1)');
    const broken = cipher.replace('$=~[];', '');
    const result = analyze(broken);
    expect(result.error ?? '').not.toBe('');
  });

  it('payload 被截断时给出结构提示', () => {
    const { cipher } = encode('alert(1)');
    const truncated = cipher.slice(0, cipher.lastIndexOf('+"\\"")())();'));
    const result = analyze(truncated);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
  });
});

describe('字典推导来自 AST，而不是猜', () => {
  it('f 来自 "false"[0]，不是 "[object Object]"', () => {
    const { cipher } = encode('alert(1)');
    const result = analyze(cipher);
    const f = result.dict.find((d) => d.label === 'f')!;
    const b = result.dict.find((d) => d.label === 'b')!;
    const a = result.dict.find((d) => d.label === 'a')!;
    expect(f.derivation).toContain('(![])+""[0]');
    expect(f.derivation).not.toContain('[object Object]');
    expect(a.derivation).toContain('(![])+""[1]');
    expect(b.derivation).toContain('({})+""[2]');
  });

  it('数字槽的下标与 ++ 次数对齐（0..9）', () => {
    const { cipher } = encode('alert(1)');
    const result = analyze(cipher);
    const digits = result.dict.filter((d) => /^\d$/.test(d.label));
    expect(digits.map((d) => d.derivation)).toEqual(
      Array.from({ length: 10 }, (_, i) => `++$ → ${i}`),
    );
  });
});
