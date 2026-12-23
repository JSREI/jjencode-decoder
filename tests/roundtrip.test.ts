import { describe, expect, it } from 'vitest';
import { encode } from '../src/core/encode';
import { checkRoundTrip, diffExcerpt, visibleChar } from '../src/core/roundtrip';

function rt(source: string) {
  const { cipher } = encode(source, '$');
  return checkRoundTrip(source, cipher)!;
}

describe('往返校验', () => {
  it('普通源码无损且可执行', () => {
    const result = rt('console.log("hi there")');
    expect(result.same).toBe(true);
    expect(result.firstDiff).toBe(-1);
    expect(result.syntaxError).toBeNull();
  });

  it('中文与 emoji 也能无损往返', () => {
    expect(rt('document.title = "你好 😀"').same).toBe(true);
  });

  it('识别八进制并位造成的差异', () => {
    const result = rt('var s = "\t0"');
    expect(result.same).toBe(false);
    expect(result.firstDiff).toBeGreaterThan(0);
    const ex = diffExcerpt('var s = "\t0"', result.decoded, result.firstDiff);
    expect(ex.want).toBe('\\t');
    expect(ex.got).toBe('H');
  });

  it('识别 \\u800 少写前导零的语法错误', () => {
    const result = rt('var s = "\u0800z"');
    expect(result.syntaxError).toMatch(/escape/i);
  });

  it('换行会被写成八进制转义，往返无损失', () => {
    // 参考编码器不用裸换行，而是写成 \12 / \15，因此内层字符串照样合法
    const result = rt('a\nb');
    expect(result.same).toBe(true);
    expect(result.syntaxError).toBeNull();
  });
});

describe('可见字符', () => {
  it('把控制字符显示成转义', () => {
    expect(visibleChar('\t')).toBe('\\t');
    expect(visibleChar('\u0001')).toBe('\\x01');
    expect(visibleChar('A')).toBe('A');
    expect(visibleChar(undefined)).toBe('∅');
  });
});
