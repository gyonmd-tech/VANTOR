import { describe, expect, it } from 'vitest';
import { Money, Quantity, DomainError, ok, err, unwrap, uuidv7 } from './index';

describe('Money', () => {
  it('avoids float errors', () => {
    expect(Money.of('0.1').plus('0.2').toString()).toBe('0.30');
    expect(0.1 + 0.2).not.toBe(0.3); // the reason Money exists
  });

  it('rounds half-up only when asked', () => {
    const line = Money.of('12345').times('0.115'); // 1419.675
    expect(line.raw.toString()).toBe('1419.675');
    expect(line.round().toString()).toBe('1419.68');
  });

  it('computes tax on a discounted line', () => {
    const gross = Money.of('15500').times(3); // 46500
    const net = gross.minus(gross.percent(5)).round(); // 44175
    const vat = net.percent(11).round(); // 4859.25
    expect(net.toString()).toBe('44175.00');
    expect(vat.toString()).toBe('4859.25');
  });

  it('formats for Indonesian UI', () => {
    expect(Money.of('1250000').format()).toBe('Rp 1.250.000');
    expect(Money.of('1250.5').format()).toBe('Rp 1.250,50');
    expect(Money.of('-500').format()).toBe('-Rp 500');
  });

  it('sums and compares', () => {
    const total = Money.sum([Money.of(100), Money.of('200.50')]);
    expect(total.equals('300.5')).toBe(true);
    expect(total.greaterThan(300)).toBe(true);
  });

  it('rejects division by zero and non-finite numbers', () => {
    expect(() => Money.of(1).dividedBy(0)).toThrow(RangeError);
    expect(() => Money.of(Number.NaN)).toThrow(RangeError);
  });

  it('serializes as a string', () => {
    expect(JSON.stringify({ a: Money.of(5) })).toBe('{"a":"5.00"}');
  });
});

describe('Quantity', () => {
  it('converts between transaction UoM and base UoM', () => {
    const dus = Quantity.of(2);
    expect(dus.toBase(48).toString()).toBe('96.0000');
    expect(Quantity.of(96).fromBase(12).toString()).toBe('8.0000');
  });

  it('keeps 4 decimals', () => {
    expect(Quantity.of(1).fromBase(3).toString()).toBe('0.3333');
  });

  it('rejects non-positive UoM factor', () => {
    expect(() => Quantity.of(1).toBase(0)).toThrow(RangeError);
  });

  it('arithmetic & predicates', () => {
    const q = Quantity.of(5).minus(7);
    expect(q.isNegative()).toBe(true);
    expect(Quantity.zero().isPositive()).toBe(false);
  });

  it('negate, abs, min, times, lessThan', () => {
    expect(Quantity.of(3).negate().toString()).toBe('-3.0000');
    expect(Quantity.of(-3).abs().toString()).toBe('3.0000');
    expect(Quantity.min(Quantity.of(2), Quantity.of(5)).toString()).toBe('2.0000');
    expect(Quantity.of('1.5').times(3).toString()).toBe('4.5000');
    expect(Quantity.of(1).lessThan(2)).toBe(true);
  });
});

describe('Result', () => {
  it('unwraps ok and throws err', () => {
    expect(unwrap(ok(3))).toBe(3);
    expect(() => unwrap(err(new DomainError('X_CODE', 'bad')))).toThrow(DomainError);
  });
});

describe('uuidv7', () => {
  it('has version 7 and variant bits', () => {
    const id = uuidv7();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is time-ordered', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a < b).toBe(true);
  });
});

describe('clock', () => {
  it('defaults to the wall clock and can be replaced', async () => {
    const { clock, setClockSource, jakartaDateOf } = await import('./clock');
    expect(Math.abs(clock.now().getTime() - Date.now())).toBeLessThan(1000);
    setClockSource(() => new Date('2026-03-19T20:00:00Z'));
    // 20:00 UTC = 03:00 WIB the next day
    expect(clock.today()).toBe('2026-03-20');
    expect(jakartaDateOf(new Date('2026-03-19T16:59:59Z'))).toBe('2026-03-19');
    setClockSource(() => new Date());
  });
});
