import { addMonths, dayMonth, daysBetween, dueDate, money, monthOf, norm, parseISO } from './format.ts'
import type { Account, Bill, Card, CardPayment, Goal, GoalMove, Kind, Market, Method, Price, Transfer, Tx } from './types'

/**
 * Em que mês uma compra no crédito pesa no caixa: o mês de vencimento da fatura.
 * Compra no dia do fechamento ou depois entra na fatura seguinte.
 */
export function invoiceMonth(purchase: string, card: Pick<Card, 'closing_day' | 'due_day'>) {
  const d = parseISO(purchase)
  let closing = monthOf(d)
  if (d.getDate() >= card.closing_day) closing = addMonths(closing, 1)
  return card.due_day <= card.closing_day ? addMonths(closing, 1) : closing
}

/** Resumo do mês. O saldo inicial de uma conta entra na sobra do mês em que ele foi registrado. */
export function summary(month: string, txs: Tx[], moves: GoalMove[], accounts: Account[] = []) {
  let entrou = 0, saiu = 0, guardou = 0
  const inicial = accounts.filter(a => !a.archived && monthOf(a.initial_date) === month).reduce((t, a) => t + +a.initial_balance, 0)
  for (const t of txs) {
    if (t.month === month) {
      if (t.kind === 'in') entrou += +t.amount
      else saiu += +t.amount
    }
  }
  for (const m of moves) if (m.month === month) guardou += +m.amount
  return { inicial, entrou, saiu, guardou, sobra: inicial + entrou - saiu - guardou }
}

/** Mês da conta fixa que o pagamento quita. No cartão, `month` é o da fatura; vale o dia da cobrança. */
export const mesDaConta = (t: Pick<Tx, 'card_id' | 'month' | 'occurred_on'>) => t.card_id ? monthOf(t.occurred_on) : t.month

/** Parcela (1..N) de uma conta parcelada em `month`; `null` se não vence nesse mês ou se for fixa contínua */
export function billInstallment(bill: Pick<Bill, 'start_month' | 'installments'>, month: string): number | null {
  if (!bill.start_month || !bill.installments) return null
  const [ay, am] = bill.start_month.split('-').map(Number)
  const [by, bm] = month.split('-').map(Number)
  const idx = (by - ay) * 12 + (bm - am) + 1
  return idx >= 1 && idx <= bill.installments ? idx : null
}

export type BillState = { bill: Bill; due: Date; paid?: Tx; days: number; status: 'paga' | 'vencida' | 'hoje' | 'logo' | 'aberta'; installment?: number }
export function billsFor(month: string, bills: Bill[], txs: Tx[]): BillState[] {
  const now = new Date()
  return bills.flatMap(bill => {
    if (!bill.active) return []
    const installment = billInstallment(bill, month)
    if (bill.start_month && bill.installments && installment === null) return []
    const due = dueDate(month, bill.due_day)
    const paid = txs.find(t => t.bill_id === bill.id && mesDaConta(t) === month)
    const days = daysBetween(now, due)
    const status: BillState['status'] = paid ? 'paga' : days < 0 ? 'vencida' : days === 0 ? 'hoje' : days <= 5 ? 'logo' : 'aberta'
    return [{ bill, due, paid, days, status, installment: installment ?? undefined }]
  }).sort((a, b) => (a.paid ? 1 : 0) - (b.paid ? 1 : 0) || a.due.getTime() - b.due.getTime())
}

export function goalProgress(goal: Goal, moves: GoalMove[]) {
  const saved = moves.filter(m => m.goal_id === goal.id).reduce((s, m) => s + +m.amount, 0)
  const left = Math.max(0, goal.target - saved)
  let perMonth: number | null = null
  if (goal.deadline && left > 0) {
    const d = parseISO(goal.deadline), n = new Date()
    const months = Math.max(1, (d.getFullYear() - n.getFullYear()) * 12 + d.getMonth() - n.getMonth())
    perMonth = left / months
  }
  return { saved, left, pct: Math.min(1, saved / goal.target), perMonth }
}

// palavras que transformam um produto em outro: "leite" não é "leite condensado", "pão" não é "pão de queijo"
const VIRA_OUTRO = new Set(['condensado', 'coco', 'soja', 'po', 'em', 'de', 'doce', 'soluvel', 'creme', 'molho', 'extrato', 'caldo', 'zero', 'diet', 'light'])

/** O item da lista ("café") é esse produto ("Cafe Pilao Trad")? */
export function mesmoProduto(item: string[], produto: string[]) {
  if (!item.length || item[0] !== produto[0]) return false
  if (!item.every(t => produto.includes(t))) return false
  return !produto.some(t => !item.includes(t) && VIRA_OUTRO.has(t))
}

/** Preço mais recente que vocês viram de um produto em cada mercado */
export function latestByMarket(prices: Price[], name: string, ean?: string | null) {
  const key = norm(name)
  if (!key) return []
  const tokens = key.split(' ')
  const hits = prices.filter(p => {
    if (ean && p.ean === ean) return true
    if (p.norm === key) return true
    return mesmoProduto(tokens, p.norm.split(' '))
  })
  const byMarket = new Map<string, Price>()
  for (const p of hits) {
    const k = p.market_id ?? '?'
    const cur = byMarket.get(k)
    if (!cur || cur.seen_at < p.seen_at) byMarket.set(k, p)
  }
  return [...byMarket.values()].sort((a, b) => a.unit_price - b.unit_price)
}

/** Para a lista atual: quanto ficaria em cada mercado, com quantos itens conhecidos */
export function basketByMarket(items: { name: string; qty: number; ean?: string | null }[], prices: Price[], markets: Market[]) {
  const rows = markets.map(m => ({ market: m, total: 0, known: 0 }))
  for (const it of items) {
    for (const p of latestByMarket(prices, it.name, it.ean)) {
      const r = rows.find(r => r.market.id === p.market_id)
      if (r) { r.total += p.unit_price * (it.qty || 1); r.known++ }
    }
  }
  return rows.filter(r => r.known > 0).sort((a, b) => b.known - a.known || a.total - b.total)
}

export const choreStatus = (lastDone: string | null, every: number) => {
  if (!lastDone) return { days: 0, label: 'nunca feita', late: true }
  const next = new Date(lastDone); next.setDate(next.getDate() + every)
  const days = daysBetween(new Date(), next)
  if (days < 0) return { days, label: `atrasada ${-days} ${-days === 1 ? 'dia' : 'dias'}`, late: true }
  if (days === 0) return { days, label: 'hoje', late: true }
  if (days === 1) return { days, label: 'amanhã', late: false }
  return { days, label: `em ${days} dias`, late: false }
}

/** Saldo de uma conta: saldo inicial + entradas − saídas (fora crédito) − faturas pagas, a partir do dia do saldo inicial */
export function accountBalance(acc: Account, txs: Tx[], pays: CardPayment[], transf: Transfer[] = []) {
  let v = +acc.initial_balance
  for (const t of txs) {
    if (t.account_id !== acc.id || t.occurred_on < acc.initial_date) continue
    if (t.kind === 'in') v += +t.amount
    else if (t.method !== 'credito') v -= +t.amount
  }
  for (const p of pays) if (p.account_id === acc.id && p.paid_on >= acc.initial_date) v -= +p.amount
  for (const t of transf) {
    if (t.occurred_on < acc.initial_date) continue
    if (t.to_account === acc.id) v += +t.amount
    if (t.from_account === acc.id) v -= +t.amount
  }
  return v
}

/** Soma do saldo de todas as contas ativas; null se ainda não há conta cadastrada */
export function saldoContas(accounts: Account[], txs: Tx[], pays: CardPayment[], transf: Transfer[] = []) {
  const ativas = accounts.filter(a => !a.archived)
  return ativas.length ? ativas.reduce((t, a) => t + accountBalance(a, txs, pays, transf), 0) : null
}

/** Cartão alimentação ativo da casa (o da pessoa, se tiver) */
export const contaVale = (accounts: Account[], member?: string | null) => {
  const vales = accounts.filter(a => !a.archived && a.kind === 'alimentacao')
  return vales.find(a => a.owner === member) ?? vales[0] ?? null
}

/** Saldo somado dos cartões alimentação; null se não há nenhum */
export function saldoVale(accounts: Account[], txs: Tx[], pays: CardPayment[], transf: Transfer[] = []) {
  const vales = accounts.filter(a => !a.archived && a.kind === 'alimentacao')
  return vales.length ? vales.reduce((t, a) => t + accountBalance(a, txs, pays, transf), 0) : null
}

/** Fatura de um cartão num mês: total das compras, quanto já foi pago e quanto falta */
export function invoice(card: Card, month: string, txs: Tx[], pays: CardPayment[]) {
  const total = txs.filter(t => t.card_id === card.id && t.month === month && t.kind === 'out').reduce((a, t) => a + +t.amount, 0)
  const pagos = pays.filter(p => p.card_id === card.id && p.month === month)
  const pago = pagos.reduce((a, p) => a + +p.amount, 0)
  return { total, pago, falta: Math.max(0, Math.round((total - pago) * 100) / 100), pagos }
}

/** Faturas que ainda vão sair das contas: fechadas e a atual (parcelas futuras não entram) */
export function faturasAPagar(cards: Card[], txs: Tx[], pays: CardPayment[], hoje: string) {
  let soma = 0
  for (const c of cards.filter(k => !k.archived)) {
    const ate = invoiceMonth(hoje, c)
    const meses = new Set(txs.filter(t => t.card_id === c.id && t.month <= ate).map(t => t.month))
    for (const m of meses) soma += invoice(c, m, txs, pays).falta
  }
  return soma
}

/** Faturas com valor em aberto (fechadas e a atual), da que vence primeiro para a última */
export function faturasAbertas(cards: Card[], txs: Tx[], pays: CardPayment[], hoje: string) {
  const opcoes: { card: Card; month: string; total: number; pago: number; falta: number; due: Date }[] = []
  for (const card of cards.filter(k => !k.archived)) {
    const ate = invoiceMonth(hoje, card)
    const meses = new Set(txs.filter(t => t.card_id === card.id && t.month <= ate).map(t => t.month))
    for (const month of meses) {
      const f = invoice(card, month, txs, pays)
      if (f.falta > 0) opcoes.push({ card, month, ...f, due: dueDate(month, card.due_day) })
    }
  }
  return opcoes.sort((a, b) => a.due.getTime() - b.due.getTime())
}

/** Próxima fatura com valor em aberto (a de vencimento mais próximo) */
export const proximaFatura = (cards: Card[], txs: Tx[], pays: CardPayment[], hoje: string) => faturasAbertas(cards, txs, pays, hoje)[0] ?? null

/** Total de gastos do mês fora do cartão de crédito (Pix, débito, dinheiro e fixas à vista) */
export function gastosAVistaDoMes(month: string, txs: Tx[]) {
  return txs
    .filter(t => t.month === month && t.kind === 'out' && t.method !== 'credito')
    .reduce((a, t) => a + +t.amount, 0)
}

/** Gasto que pesa no mês: no crédito, cada parcela no mês da fatura dela; à vista, pela data. Pagamento de fatura não conta de novo. */
export const ehGastoDoMes = (t: Tx, month: string) =>
  t.kind === 'out' && (t.method === 'credito' ? t.month === month : t.occurred_on.slice(0, 7) === month.slice(0, 7))

/** Total gasto no mês e quanto disso foi no cartão */
export function gastosDoMes(month: string, txs: Tx[]) {
  let total = 0, cartao = 0
  for (const t of txs) {
    if (!ehGastoDoMes(t, month)) continue
    total += +t.amount
    if (t.method === 'credito') cartao += +t.amount
  }
  return { total: Math.round(total * 100) / 100, cartao: Math.round(cartao * 100) / 100 }
}

/** Entradas reais ocorridas dentro do mês */
export function entrouNoMes(month: string, txs: Tx[]) {
  const ym = month.slice(0, 7)
  return txs
    .filter(t => t.occurred_on.slice(0, 7) === ym && t.kind === 'in')
    .reduce((a, t) => a + +t.amount, 0)
}

export const ehContaEmpresa = (name: string) => /\b(pj|empresa|mei|cnpj|empresarial)\b/.test(norm(name))

/** Contas bancárias (não alimentação) ativas pertencentes a uma pessoa */
export const contasDaPessoa = (accounts: Account[], member: string | null | undefined) =>
  accounts.filter(a => !a.archived && a.kind !== 'alimentacao' && a.owner === member)

/** Conta padrão de uma pessoa: prefere a pessoal dela, depois qualquer dela, depois da casa */
export const contaPadrao = (accounts: Account[], member: string | null | undefined) => {
  const minhas = contasDaPessoa(accounts, member)
  return (minhas.find(a => !ehContaEmpresa(a.name))
    ?? minhas[0]
    ?? accounts.find(a => !a.archived && a.kind !== 'alimentacao')
    ?? accounts.find(a => !a.archived))?.id ?? null
}

/** Avisa se uma saída/pagamento excede o saldo atual da conta escolhida */
export function alertaSaldoInsuficiente(
  contaId: string | null,
  valor: number,
  accounts: Account[],
  txs: Tx[],
  pays: CardPayment[],
  transf: Transfer[],
  ignorar = 0,
): string | null {
  if (!contaId || valor <= 0) return null
  const acc = accounts.find(a => a.id === contaId && !a.archived)
  if (!acc) return null
  const saldo = accountBalance(acc, txs, pays, transf) + ignorar
  if (valor <= saldo + 0.005) return null
  const outras = accounts.filter(a => !a.archived && a.kind !== 'alimentacao' && a.id !== acc.id && accountBalance(a, txs, pays, transf) >= valor - 0.005)
  const dica = outras.length ? ` Isso saiu de ${outras.map(o => o.name).join(' ou ')} ou faltou transferir antes?` : ' Faltou lançar uma entrada ou transferência?'
  return `${acc.name} está com ${money(saldo)}.${dica}`
}

/** Avisa se já existe lançamento ou pagamento de fatura igual (±2 dias, mesmo valor) */
export function alertaDuplicataTx(
  p: { kind: Kind; amount: number; occurredOn: string; method: Method; cardId: string | null; accountId: string | null },
  txs: Tx[],
): string | null {
  if (p.amount <= 0) return null
  const alvo = parseISO(p.occurredOn)
  const hit = txs.find(t =>
    t.kind === p.kind
    && Math.abs(+t.amount - p.amount) < 0.005
    && (p.method === 'credito' ? t.card_id === p.cardId : t.account_id === p.accountId)
    && Math.abs(daysBetween(parseISO(t.occurred_on), alvo)) <= 2,
  )
  return hit ? `Já existe "${hit.description}" de ${money(+hit.amount)} em ${dayMonth(hit.occurred_on)}. Lançar mesmo assim?` : null
}

export function alertaDuplicataFatura(cardId: string | null, amount: number, paidOn: string, pays: CardPayment[]): string | null {
  if (!cardId || amount <= 0) return null
  const alvo = parseISO(paidOn)
  const hit = pays.find(p =>
    p.card_id === cardId
    && Math.abs(+p.amount - amount) < 0.005
    && Math.abs(daysBetween(parseISO(p.paid_on), alvo)) <= 2,
  )
  return hit ? `Já existe um pagamento de ${money(+hit.amount)} em ${dayMonth(hit.paid_on)} neste cartão. Salvar outro mesmo assim?` : null
}

/** Detecta se a descrição parece pagamento de fatura ou transferência digitados em + Lançar */
export function alertaDestinoErrado(kind: Kind, desc: string): string | null {
  const d = norm(desc)
  if (!d) return null
  if (kind === 'out' && /\bfatura\b|pag(ar|amento).{0,10}cart(ao|oes)/.test(d))
    return 'Pagamento de fatura deve ser feito em Dinheiro › A pagar › Pagar fatura (para abater a fatura e não dobrar o gasto).'
  if (/\btransfer|\benviei (pro|para|pra)\b|\bmandei (pro|para|pra)\b/.test(d))
    return 'Se foi passagem de dinheiro entre contas de vocês (ex: PJ ↔ Pessoal), lance em Dinheiro › Saldos › Transferir.'
  return null
}

/** Separa contas, lançamentos, faturas pagas e caixinhas da casa (pessoal) e da empresa (PJ) */
export function porEscopo(escopo: 'tudo' | 'pessoal' | 'pj', d: { accounts: Account[]; cards: Card[]; txs: Tx[]; cardPays: CardPayment[]; moves: GoalMove[] }) {
  if (escopo === 'tudo') return { accounts: d.accounts, txs: d.txs, pays: d.cardPays, moves: d.moves }
  const pj = escopo === 'pj'
  const contasPJ = new Set(d.accounts.filter(a => ehContaEmpresa(a.name)).map(a => a.id))
  const cartoesPJ = new Set(d.cards.filter(c => ehContaEmpresa(c.name)).map(c => c.id))
  const ehPJ = (t: Tx) => t.account_id ? contasPJ.has(t.account_id) : t.card_id ? cartoesPJ.has(t.card_id) : false
  const payEhPJ = (p: CardPayment) => p.account_id ? contasPJ.has(p.account_id) : cartoesPJ.has(p.card_id)
  return {
    accounts: d.accounts.filter(a => ehContaEmpresa(a.name) === pj),
    txs: d.txs.filter(t => ehPJ(t) === pj),
    pays: d.cardPays.filter(p => pj ? payEhPJ(p) : !cartoesPJ.has(p.card_id)),
    moves: pj ? [] : d.moves,
  }
}
