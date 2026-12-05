import { describe, expect, it } from 'vitest';
import { isLoanIn, isLoanOut } from './plans';

describe('loan groups read by name, as HTQT does', () => {
  it('asks for the bank contract on a bank loan, not on a personal one', () => {
    expect(isLoanIn('Thu vay ngân hàng')).toBe(true);
    expect(isLoanIn('Giải ngân vay')).toBe(true);
    expect(isLoanIn('Thu vay cá nhân')).toBe(false);
    expect(isLoanIn('Thu lãi tiền gửi ngân hàng')).toBe(false);
    expect(isLoanOut('Chi trả nợ gốc vay ngân hàng')).toBe(true);
    expect(isLoanOut('Trả nợ vay')).toBe(true);
    expect(isLoanOut('Chi trả nợ gốc vay cá nhân')).toBe(false);
    expect(isLoanOut('Tiền lãi vay')).toBe(false);
  });
});
