import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** Argon2id password hashing (OWASP-recommended parameters). */
@Injectable()
export class PasswordService {
  private static readonly OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
  /** Used to keep timing constant when the account does not exist. */
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return hash(password, PasswordService.OPTS);
  }

  async verify(passwordHash: string | null, password: string): Promise<boolean> {
    if (!passwordHash) {
      this.dummyHash ??= this.hash('bunora-timing-equaliser-1');
      await verify(await this.dummyHash, password).catch(() => false);
      return false;
    }
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }
}
