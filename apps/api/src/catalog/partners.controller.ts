import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/auth.guard';
import { textWhere } from '../common/list';
import { PrismaService } from '../prisma.service';

/** The partner catalogue (template 05), for pickers: contractor of a contract, payee of a payment. */
@Controller('partners')
export class PartnersController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('q') q?: string, @Query('role') role?: string) {
    return this.prisma.partner.findMany({
      where: { ...textWhere(q, ['name', 'shortName', 'taxCode']), ...(role && { role }) },
      select: { taxCode: true, name: true, shortName: true, role: true, bank: true, accountNo: true, branch: true },
      orderBy: { name: 'asc' }, take: q ? 30 : 1000,
    });
  }
}
