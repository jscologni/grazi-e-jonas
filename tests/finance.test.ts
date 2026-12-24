// Rodar: node tests/finance.test.ts
import assert from 'node:assert/strict'
import {
  alertaDestinoErrado, alertaDuplicataFatura, alertaDuplicataTx,
  alertaSaldoInsuficiente, billInstallment, billsFor, contaPadrao, contasDaPessoa, doQuem, ehContaEmpresa,
  entrouNoMes, faturasAbertas, lancamentosDoMes, umaPorCompra, gastosAVistaDoMes, gastosDoMes, proximaFatura,
} from '../src/lib/finance.ts'
import type { Account, Bill, Card, CardPayment, Tx } from '../src/lib/types.ts'

const GRAZI = 'u-grazi'
const contas: Account[] = [
  { id: 'pj', name: 'Nubank PJ', kind: 'conta', owner: GRAZI, initial_balance: 84.29, initial_date: '2026-11-03', archived: false, created_at: '2026-11-08' },
  { id: 'pf', name: 'Nubank Pessoal', kind: 'conta', owner: GRAZI, initial_balance: 0, initial_date: '2026-11-01', archived: false, created_at: '2026-12-02' },
]

// 1) Prefere conta pessoal em vez de PJ como padrão
assert.equal(contaPadrao(contas, GRAZI), 'pf')
assert.equal(contasDaPessoa(contas, GRAZI).length, 2)

// 2) Avisa se conta não tem saldo suficiente e sugere a outra que tem
assert.match(alertaSaldoInsuficiente('pf', 50, contas, [], [], []) ?? '', /Nubank Pessoal está com R\$ 0,00.*Nubank PJ/)
assert.equal(alertaSaldoInsuficiente('pj', 50, contas, [], [], []), null)

// 3) Detecta possível duplicata (±2 dias, mesmo valor e cartão/conta)
const txs = [{
  id: '1', kind: 'out', amount: 110.26, description: 'Roupas', category_id: null, member_id: GRAZI,
  occurred_on: '2026-11-28', month: '2026-12-01', method: 'credito', card_id: 'c1',
  group_id: null, installment: 1, installments: 4, bill_id: null, trip_id: null, account_id: null,
  created_by: GRAZI, created_at: '2026-11-28',
}] as Tx[]
assert.match(alertaDuplicataTx({ kind: 'out', amount: 110.26, occurredOn: '2026-11-29', method: 'credito', cardId: 'c1', accountId: null }, txs) ?? '', /Roupas/)
assert.equal(alertaDuplicataTx({ kind: 'out', amount: 50, occurredOn: '2026-11-29', method: 'credito', cardId: 'c1', accountId: null }, txs), null)

const pays = [{ id: 'p1', card_id: 'c1', account_id: 'pf', amount: 225, month: '2026-11-01', paid_on: '2026-11-10', member_id: GRAZI, created_at: '2026-11-10' }] as CardPayment[]
assert.match(alertaDuplicataFatura('c1', 225, '2026-11-10', pays) ?? '', /225,00/)

// 4) Detecta pagamento de fatura ou transferência em + Lançar
assert.match(alertaDestinoErrado('out', 'Pagamento fatura nubank') ?? '', /Pagar fatura/)
assert.match(alertaDestinoErrado('out', 'Transferência para pessoal') ?? '', /Transferir/)
assert.equal(alertaDestinoErrado('out', 'Mercado Bistek'), null)

// 5) Identificação PJ
assert.equal(ehContaEmpresa('Nubank PJ'), true)
assert.equal(ehContaEmpresa('Nubank Pessoal'), false)
const cartoes = [{ id: 'c1', name: 'Nubank Grazi', color: 'uva', closing_day: 3, due_day: 10, limit_amount: 4000, owner: GRAZI, archived: false, created_at: '2026-10-01' }] as Card[]

// 6) Contas parceladas (ex: viagem em 10x fora do cartão)
const bills: Bill[] = [
  { id: 'fixa', name: 'Internet', emoji: '📶', amount: 120, due_day: 10, variable: false, category_id: null, active: true },
  { id: 'viagem', name: 'Viagem', emoji: '✈️', amount: 500, due_day: 15, variable: false, category_id: null, active: true, start_month: '2027-01-01', installments: 10 },
]
assert.equal(billInstallment(bills[0], '2027-01-01'), null)
assert.equal(billInstallment(bills[1], '2026-12-01'), null)
assert.equal(billInstallment(bills[1], '2027-01-01'), 1)
assert.equal(billInstallment(bills[1], '2027-10-01'), 10)
assert.equal(billInstallment(bills[1], '2027-11-01'), null)
assert.equal(billsFor('2026-12-01', bills, []).map(e => e.bill.id).join(','), 'fixa')
assert.equal(billsFor('2027-01-01', bills, []).find(e => e.bill.id === 'viagem')?.installment, 1)
assert.equal(billsFor('2027-11-01', bills, []).map(e => e.bill.id).join(','), 'fixa')

// 7) Próxima fatura e gastos à vista
const prox = proximaFatura(cartoes, txs, pays, '2026-12-05')
assert.equal(prox?.month, '2026-12-01')
assert.equal(prox?.falta, 110.26)
assert.equal(gastosAVistaDoMes('2026-12-01', txs), 0)
assert.equal(faturasAbertas(cartoes, txs, pays, '2026-12-05').length, 1)
// no crédito, a parcela conta no mês da fatura (comprada 28/11, fatura de dez); pagamento da fatura não entra de novo
assert.deepEqual(gastosDoMes('2026-11-01', txs), { total: 0, cartao: 0 })
assert.deepEqual(gastosDoMes('2026-12-01', txs), { total: 110.26, cartao: 110.26 })
// à vista conta pela data
assert.deepEqual(gastosDoMes('2026-11-01', [{ ...txs[0], method: 'pix', card_id: null }]), { total: 110.26, cartao: 0 })
assert.equal(entrouNoMes('2026-11-01', txs), 0)

// de quem é: conta com dono manda; cartão dos dois vai por quem lançou; PJ fica só no PJ
{
  const JONAS = 'u-jonas'
  const base = { ...txs[0], card_id: null, account_id: null, member_id: null }
  const d = {
    accounts: [...contas, { ...contas[1], id: 'jo', name: 'Sicredi', owner: JONAS }, { ...contas[1], id: 'casa', name: 'Caixa', owner: null }],
    cards: [{ ...cartoes[0], id: 'k-dois', owner: null }, { ...cartoes[0], id: 'k-jo', owner: JONAS }],
    bills: [], goals: [], cardPays: [], moves: [],
    txs: [
      { ...base, id: 'a', account_id: 'jo', member_id: GRAZI },          // conta do Jonas → Jonas
      { ...base, id: 'b', card_id: 'k-dois', member_id: GRAZI },         // cartão dos dois → quem lançou (Grazi)
      { ...base, id: 'c', card_id: 'k-jo', member_id: GRAZI },           // cartão do Jonas → Jonas
      { ...base, id: 'd', account_id: 'casa' },                          // ninguém → dos dois
      { ...base, id: 'e', account_id: 'pj', member_id: GRAZI },          // PJ → só PJ
    ],
  }
  const ids = (q: string) => doQuem(q, d).txs.map(t => t.id).join('')
  assert.equal(ids(JONAS), 'acd')
  assert.equal(ids(GRAZI), 'bd')
  assert.equal(ids('pj'), 'e')
  assert.deepEqual(doQuem(GRAZI, d).accounts.map(a => a.id), ['pf', 'casa'])
  assert.deepEqual(doQuem(GRAZI, d).cards.map(c => c.id), ['k-dois'])
}

// A lista do mês: nada some, parcela não repete e o que conta bate com o total
{
  const t = (id: string, x: Partial<Tx>) => ({ ...txs[0], id, amount: 10, occurred_on: '2026-12-20', month: '2026-12-01', method: 'credito', ...x }) as Tx
  const l = [
    t('pix', { method: 'pix', card_id: null }),
    t('proxima', { month: '2027-01-01' }),                                            // compra de dezembro na fatura de janeiro
    t('p2', { group_id: 'g', month: '2027-02-01' }), t('p1', { group_id: 'g', month: '2027-01-01' }), // parcelada: uma linha só
    t('q1', { group_id: 'h' }), t('q2', { group_id: 'h', month: '2027-01-01' }),      // a 1ª já conta em dezembro
    t('antiga', { occurred_on: '2026-10-05', group_id: 'i' }),                        // parcela de compra antiga
    t('outra', { occurred_on: '2026-11-05', month: '2026-11-01' }),                   // não é de dezembro
    t('salario', { kind: 'in', method: 'pix' }),
  ]
  assert.deepEqual(lancamentosDoMes('2026-12-01', l).map(x => x.id).sort(), ['antiga', 'p1', 'pix', 'proxima', 'q1', 'salario'])
  assert.deepEqual(lancamentosDoMes('2027-01-01', l).map(x => x.id).sort(), ['p1', 'proxima', 'q2'])
  assert.deepEqual(umaPorCompra(l).filter(x => x.group_id === 'g').map(x => x.id), ['p1'])
  assert.equal(gastosDoMes('2026-12-01', l).total, 30)
}

console.log('ok: travas financeiras validadas')
