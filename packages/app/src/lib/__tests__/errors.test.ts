import { errorMessage } from '../errors';

describe('errorMessage', () => {
  it('gives the message of an Error', () => {
    expect(errorMessage(new Error('No active server'))).toBe('No active server');
  });

  it('gives the message of an Error that carries a status, as apiFetch throws', () => {
    const err = Object.assign(new Error('Request failed: 500'), { status: 500 });
    expect(errorMessage(err)).toBe('Request failed: 500');
  });

  it('gives the message of an object that has one, as reading .message did', () => {
    expect(errorMessage({ message: 'plain object' })).toBe('plain object');
  });

  it('gives a thrown string as text', () => {
    expect(errorMessage('went wrong')).toBe('went wrong');
  });

  it('gives other values as text', () => {
    expect(errorMessage(42)).toBe('42');
    expect(errorMessage(null)).toBe('null');
  });
});
