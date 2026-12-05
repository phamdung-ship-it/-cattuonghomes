import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { prismaOptions } from './db';
import { PrismaClient } from './generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super(prismaOptions());
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
