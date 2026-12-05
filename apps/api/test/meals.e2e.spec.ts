import { mealCharge, MEAL_PRICE } from '../src/ops/meals.controller';
import { useApp } from './harness';

const { http, signInAs } = useApp();

describe('HCNS meals: monthly registration, the day’s price, payment and the kitchen balance', () => {
  it('charges a staff member each registered day at the day’s price and a guest party nothing', () => {
    const prices = new Map([['2027-01-05', 30_000]]);
    expect(mealCharge({ kind: 'STAFF', days: [5, 6, 6], dayQty: {} }, '2027-01', prices)).toEqual({ meals: 2, amount: 30_000 + MEAL_PRICE });
    expect(mealCharge({ kind: 'GUEST', days: [], dayQty: { '5': 12, '6': 3 } }, '2027-01', prices)).toEqual({ meals: 15, amount: 0 });
  });

  it('lets a person register, the kitchen set a day’s price and mark the payment, and reports the balance', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const mine = (await http().post('/meals').set('Cookie', ks).send({ month: '2027-01', kind: 'STAFF', days: [5, 6] }).expect(201)).body;
    expect(mine).toMatchObject({ meals: 2, amount: String(2 * MEAL_PRICE) });
    await http().post('/meals').set('Cookie', ks).send({ month: '2027-01', kind: 'STAFF', days: [7] }).expect(409);
    await http().post('/meals').set('Cookie', ks).send({ month: '2027-01', kind: 'GUEST', guest: 'Đoàn khảo sát', dayQty: { '5': 10 } }).expect(403);
    await http().post('/meals').set('Cookie', hc).send({ month: '2027-01', kind: 'GUEST', guest: 'Đoàn khảo sát', dayQty: { '5': 10 } }).expect(201);

    await http().put('/meals/days/2027-01-05').set('Cookie', ks).send({ served: 12, unitPrice: 30_000 }).expect(403);
    await http().put('/meals/days/2027-01-05').set('Cookie', hc).send({ served: 12, unitPrice: 30_000 }).expect(200);
    await http().post(`/meals/${mine.id}/paid`).set('Cookie', ks).expect(403);
    await http().post(`/meals/${mine.id}/paid`).set('Cookie', hc).expect(200);
    await http().patch(`/meals/${mine.id}`).set('Cookie', ks).send({ month: '2027-01', kind: 'STAFF', days: [5] }).expect(409);

    const month = (await http().get('/meals/2027-01').set('Cookie', hc).expect(200)).body;
    expect(month.totals).toMatchObject({ registered: 12, paid: 30_000 + MEAL_PRICE, served: 12, spent: 12 * 30_000, balance: 30_000 + MEAL_PRICE - 12 * 30_000 });
    expect((await http().get('/meals/2027-01').set('Cookie', ks).expect(200)).body.rows).toHaveLength(1);
    expect(month.asked).toEqual({ 5: 11, 6: 1 });
  });

  it('lets HCNS change the meal price, repricing unpaid meals but not paid ones or priced days', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: kt } = await signInAs('kt', ['HOME-FIN-02']);
    const a = (await http().post('/meals').set('Cookie', ks).send({ month: '2027-01', kind: 'STAFF', days: [5, 6] }).expect(201)).body;
    const b = (await http().post('/meals').set('Cookie', kt).send({ month: '2027-01', kind: 'STAFF', days: [6] }).expect(201)).body;
    await http().post(`/meals/${b.id}/paid`).set('Cookie', hc).expect(200);
    await http().put('/meals/days/2027-01-05').set('Cookie', hc).send({ served: 2, unitPrice: 30_000 }).expect(200);

    await http().put('/meals/price').set('Cookie', ks).send({ price: 28_000 }).expect(403);
    await http().put('/meals/price').set('Cookie', hc).send({ price: 10 }).expect(400);
    await http().put('/meals/price').set('Cookie', hc).send({ price: 28_000 }).expect(200);

    const month = (await http().get('/meals/2027-01').set('Cookie', hc).expect(200)).body;
    expect(month.mealPrice).toBe(28_000);
    const amount = (id: string) => month.rows.find((r: { id: string }) => r.id === id).amount;
    expect(amount(a.id)).toBe(30_000 + 28_000);
    expect(amount(b.id)).toBe(MEAL_PRICE);
    expect(month.totals).toMatchObject({ paid: MEAL_PRICE, unpaid: 58_000 });
    expect((await http().post('/meals').set('Cookie', hc).send({ month: '2027-01', kind: 'STAFF', days: [8] }).expect(201)).body.amount).toBe('28000');
  });
});
