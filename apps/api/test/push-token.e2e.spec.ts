import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('push tokens', () => {
  it('ties a browser to whoever signed in last and forgets it on sign-out', async () => {
    const a = await signInAs('push.a', []);
    const b = await signInAs('push.b', []);
    const token = 'tok-'.padEnd(40, 'x');
    await http().post('/notifications/push-token').set('Cookie', a.cookie).send({ token: 'short' }).expect(400);
    await http().post('/notifications/push-token').set('Cookie', a.cookie).send({ token }).expect(200);
    await http().post('/notifications/push-token').set('Cookie', b.cookie).send({ token }).expect(200);
    expect(await ctx.prisma.pushToken.findMany({ select: { userId: true } })).toEqual([{ userId: b.user.id }]);
    // Someone else cannot drop it; its owner can.
    await http().post('/notifications/push-token/remove').set('Cookie', a.cookie).send({ token }).expect(200);
    expect(await ctx.prisma.pushToken.count()).toBe(1);
    await http().post('/notifications/push-token/remove').set('Cookie', b.cookie).send({ token }).expect(200);
    expect(await ctx.prisma.pushToken.count()).toBe(0);
  });
});
