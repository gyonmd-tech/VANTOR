import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import { AppConfig } from '../../config.js';
import { open, seal } from '../../platform/crypto/secret-box.js';

/** Per-person amounts are stored sealed with the HR data key (PY-R01, ADR-041 §3). */
@Injectable()
export class PayrollCrypto {
  constructor(private readonly config: AppConfig) {}
  private key(): string {
    if (!this.config.hrDataKey) throw new DomainError('HR_KEY_MISSING', 'Kunci data HR (HR_DATA_KEY) belum diatur di server.');
    return this.config.hrDataKey;
  }
  seal<T>(value: T): string {
    return seal(JSON.stringify(value), this.key());
  }
  open<T>(sealed: string): T {
    return JSON.parse(open(sealed, this.key())) as T;
  }
}
