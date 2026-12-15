import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { CARD_COLORS, GOAL_COLORS, METHODS } from '../lib/catalog'
import {
  alertaDuplicataFatura, alertaSaldoInsuficiente, billsFor, contaPadrao,
  accountBalance, ehContaEmpresa, ehGastoDoMes, entrouNoMes, gastosDoMes, goalProgress, invoice, invoiceMonth,
  doQuem, type BillState,
} from '../lib/finance'
import { addMonths, dayMonth, dueDate, iso, monthName, monthOf, monthShort, money, norm, parseISO, today } from '../lib/format'
import { say, useStore } from '../lib/store'
import { supabase } from '../lib/supabase'
import type { Bill, Card, CardPayment, Goal, Method, Tx } from '../lib/types'
import { Adesivo, Cartaz, MesNav, Sheet, Teclado, useCents } from '../ui'
import { Lancar } from './Lancar'
import { DeQuem, EscolherConta, Saldos } from './Saldos'

type Aba = 'mes' | 'saldos'
type Filtro = 'entrou' | 'saiu' | 'falta'

const lerSubAba = (): Aba => {
  const p = location.hash.replace('#', '').split('/')[1]
  return p === 'saldos' || p === 'contas' || p === 'caixinhas' ? 'saldos' : 'mes'
}

/** Dinheiro: "Este mês" (resumo, o que pagar, para onde foi e os lançamentos) e "Saldos" (contas e caixinhas) */
export function Dinheiro({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const s = useStore()
  const [aba, setAba] = useState<Aba>(lerSubAba)
  const [escolhido, setQuem] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro | null>(null)

  useEffect(() => {
    const h = () => { if (location.hash.startsWith('#dinheiro')) setAba(lerSubAba()) }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])

  const trocarAba = (nova: Aba) => {
    setAba(nova)
    history.replaceState(null, '', nova === 'mes' ? '#dinheiro' : '#dinheiro/saldos')
  }

  const temPJ = useMemo(() => s.accounts.some(a => !a.archived && ehContaEmpresa(a.name)), [s.accounts])
  const quem = escolhido ?? s.me?.user_id ?? s.members[0]?.user_id ?? ''
  const pj = quem === 'pj'
  const { accounts, txs, pays, cards, bills, goals } = useMemo(
    () => doQuem(quem, { ...s, cards: s.cards.filter(k => !k.archived), goals: s.goals.filter(g => !g.archived) }),
    [quem, s.accounts, s.cards, s.bills, s.goals, s.txs, s.cardPays, s.moves]) // eslint-disable-line react-hooks/exhaustive-deps

  const gastos = gastosDoMes(month, txs)
  const temPagar = cards.length + bills.length > 0
  const saldo = accounts.filter(a => !a.archived && a.kind !== 'alimentacao').reduce((t, a) => t + accountBalance(a, s.txs, s.cardPays, s.transfers), 0)
  const filtrar = (f: Filtro) => setFiltro(atual => atual === f ? null : f)
  const falta = cards.reduce((a, k) => a + invoice(k, month, s.txs, s.cardPays).falta, 0)
    + billsFor(month, bills, s.txs).filter(e => !e.paid).reduce((a, e) => a + +e.bill.amount, 0)

  return (
    <div className="page">
      <div className="topo" style={{ alignItems: 'center' }}>
        <h1 className="titulo">Dinheiro</h1>
        {aba === 'mes' && <MesNav month={month} onChange={setMonth} />}
      </div>

      {(s.members.length > 1 || temPJ) && (
        <div className="segmento" style={{ marginBottom: 10 }} aria-label="De quem ver">
          {s.members.map(m => (
            <button key={m.user_id} type="button" aria-pressed={quem === m.user_id} onClick={() => { setQuem(m.user_id); setFiltro(null) }}>
              <Adesivo fruit={m.fruit} size={20} /> {m.name}
            </button>
          ))}
          {temPJ && <button type="button" aria-pressed={pj} onClick={() => { setQuem('pj'); setFiltro(null) }}>PJ</button>}
        </div>
      )}

      <div className="abas" role="tablist" style={{ margin: '0 0 12px' }}>
        <button role="tab" aria-selected={aba === 'mes'} onClick={() => trocarAba('mes')}>Este mês</button>
        <button role="tab" aria-selected={aba === 'saldos'} onClick={() => trocarAba('saldos')}>{pj ? 'Saldos' : 'Saldos e caixinhas'}</button>
      </div>

      {aba === 'saldos' ? (<><Saldos quem={quem} />{!pj && <Caixinhas month={month} goals={goals} quem={quem} />}</>) : (
        <>
          <div className="card-financeiro card-dinheiro-resumo">
            <div className="card-financeiro-topo">
              <div className="card-financeiro-rotulo"><span>{pj ? 'Dinheiro nas contas PJ' : 'Dinheiro nas contas'}</span></div>
              <div className="card-financeiro-valor cabe"><Cartaz value={saldo} size="xg" /></div>
            </div>
            <div className="card-dinheiro-linhas" style={{ gridTemplateColumns: `repeat(${temPagar ? 3 : 2}, 1fr)` }}>
              {([['entrou', 'Entrou', entrouNoMes(month, txs), 'entra'], ['saiu', 'Saiu', gastos.total, 'sai'],
                ...(temPagar ? [['falta', 'Falta pagar', falta, falta > 0 ? 'sai' : 'entra']] : [])] as [Filtro, string, number, string][]).map(([id, nome, v, cor]) => (
                <button key={id} type="button" className="card-dinheiro-item filtro" aria-pressed={filtro === id} onClick={() => filtrar(id)}>
                  <span className="card-dinheiro-rotulo">{nome}</span>
                  <b className={`card-dinheiro-val ${cor}`} style={{ fontSize: 'clamp(12px, 3.7vw, 15px)', whiteSpace: 'nowrap' }}>{money(v)}</b>
                </button>
              ))}
            </div>
          </div>
          {filtro && (
            <button type="button" className="link pequeno" style={{ minHeight: 36, margin: '6px 4px 0', color: 'var(--tomate)' }} onClick={() => setFiltro(null)}>
              Mostrando só {filtro === 'entrou' ? 'o que entrou' : filtro === 'saiu' ? 'o que saiu' : 'o que falta pagar'} · ver tudo ✕
            </button>
          )}

          {filtro !== 'entrou' && filtro !== 'saiu' && (!pj || temPagar) && <ParaPagar month={month} setMonth={setMonth} cards={cards} bills={bills} quem={pj ? null : quem} soAbertos={filtro === 'falta'} />}
          {filtro !== 'falta' && <Lancamentos key={`${quem}-${filtro}`} month={month} txs={txs} pays={pays} modo={filtro ?? 'tudo'} />}
        </>
      )}
    </div>
  )
}

/** Ids cujo valor subiu com a tela aberta (conta que acabou de ser paga, fatura que recebeu pagamento): ganham o carimbo */
function useSubiu(valores: Record<string, number>, escopo: string) {
  const anterior = useRef<{ escopo: string; v: Record<string, number> } | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const assinatura = JSON.stringify(valores)
  useEffect(() => {
    const a = anterior.current
    anterior.current = { escopo, v: valores }
    if (!a || a.escopo !== escopo) return
    const novos = Object.keys(valores).filter(k => k in a.v && valores[k] > a.v[k])
    if (novos.length) setIds(novos)
  }, [assinatura, escopo]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ids.length) return
    const t = window.setTimeout(() => setIds([]), 1700)
    return () => window.clearTimeout(t)
  }, [ids])
  return ids
}

/* ------------------------------------------------------------------ para onde foi + lançamentos */
type MovExtrato =
  | { tipo: 'tx'; id: string; dia: string; tx: Tx; valor: number }
  | { tipo: 'pay'; id: string; dia: string; pay: CardPayment; valor: number }

function Lancamentos({ month, txs, pays, modo }: { month: string; txs: Tx[]; pays: CardPayment[]; modo: 'tudo' | 'entrou' | 'saiu' }) {
  const s = useStore()
  const [busca, setBusca] = useState('')
  const [verBusca, setVerBusca] = useState(false)
  const [todasCats, setTodasCats] = useState(false)
  const [catFiltro, setCatFiltro] = useState<{ mes: string; id: string | null }>({ mes: month, id: null })
  const categoriaFiltro = catFiltro.mes === month ? catFiltro.id : null
  const [aberto, setAberto] = useState<Tx | null>(null)
  const lancamentosRef = useRef<HTMLDivElement>(null)
  const ym = month.slice(0, 7)
  const q = norm(busca)

  // tudo o que aconteceu no mês (pela data), com as faturas pagas; com categoria escolhida, só os gastos dela
  const lista = useMemo<MovExtrato[]>(() => {
    const base: MovExtrato[] = categoriaFiltro
      ? txs.filter(t => ehGastoDoMes(t, month) && (t.category_id ?? '-') === categoriaFiltro)
          .map(t => ({ tipo: 'tx' as const, id: t.id, dia: t.occurred_on, tx: t, valor: +t.amount }))
      : modo === 'saiu'
      ? txs.filter(t => ehGastoDoMes(t, month)).map(t => ({ tipo: 'tx' as const, id: t.id, dia: t.occurred_on, tx: t, valor: +t.amount }))
      : modo === 'entrou'
      ? txs.filter(t => t.kind === 'in' && t.occurred_on.slice(0, 7) === ym).map(t => ({ tipo: 'tx' as const, id: t.id, dia: t.occurred_on, tx: t, valor: +t.amount }))
      : [
          ...txs.filter(t => t.occurred_on.slice(0, 7) === ym).map(t => ({ tipo: 'tx' as const, id: t.id, dia: t.occurred_on, tx: t, valor: +t.amount })),
          ...pays.filter(p => p.paid_on.slice(0, 7) === ym).map(p => ({ tipo: 'pay' as const, id: `pay-${p.id}`, dia: p.paid_on, pay: p, valor: +p.amount })),
        ]
    if (!q) return base
    return base.filter(m => {
      const texto = m.tipo === 'pay'
        ? `fatura ${s.cards.find(k => k.id === m.pay.card_id)?.name ?? ''} ${s.accounts.find(a => a.id === m.pay.account_id)?.name ?? ''}`
        : `${m.tx.description} ${s.categories.find(k => k.id === m.tx.category_id)?.name ?? ''} ${s.cards.find(k => k.id === m.tx.card_id)?.name ?? ''} ${s.accounts.find(a => a.id === m.tx.account_id)?.name ?? ''}`
      return norm(`${texto} ${money(m.valor)} ${m.valor}`).includes(q)
    })
  }, [categoriaFiltro, modo, txs, pays, month, ym, q, s.categories, s.cards, s.accounts])

  const porDia = useMemo(() => {
    const m = new Map<string, MovExtrato[]>()
    for (const item of lista) m.set(item.dia, [...(m.get(item.dia) ?? []), item])
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [lista])

  const porCategoria = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of txs) if (ehGastoDoMes(t, month)) m.set(t.category_id ?? '-', (m.get(t.category_id ?? '-') ?? 0) + +t.amount)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [txs, month])
  const totalGasto = porCategoria.reduce((a, [, v]) => a + v, 0)
  const maior = porCategoria[0]?.[1] ?? 0
  const cat = (id: string | null) => s.categories.find(k => k.id === id)
  const nomeCat = (id: string | null) => `${cat(id)?.emoji ?? '📦'} ${cat(id)?.name ?? 'Sem categoria'}`
  const visiveis = todasCats ? porCategoria : porCategoria.slice(0, 4)

  const escolherCategoria = (id: string) => {
    if (categoriaFiltro === id) return setCatFiltro({ mes: month, id: null })
    setCatFiltro({ mes: month, id })
    setTimeout(() => lancamentosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  return (
    <>
      {modo !== 'entrou' && porCategoria.length > 0 && (
        <>
          <div className="secao"><h2 className="subtitulo">Para onde foi</h2></div>
          <div className="bloco papel" style={{ padding: 8 }}>
            {visiveis.map(([id, v]) => {
              const ativa = categoriaFiltro === id
              return (
                <button key={id} type="button" onClick={() => escolherCategoria(id)} className={`linha-categoria-filtro ${ativa ? 'ativa' : ''}`} aria-pressed={ativa}>
                  <div className="linha-cat-topo">
                    <span className="linha-cat-nome"><span>{nomeCat(id)}</span></span>
                    <span className="num linha-cat-valor">{money(v)} <span className="leve pequeno">{Math.round((v / totalGasto) * 100)}%</span></span>
                  </div>
                  <div className="linha-cat-barra" aria-hidden>
                    <motion.div initial={{ width: 0 }} animate={{ width: `${(v / maior) * 100}%` }} transition={{ duration: 0.5 }}
                      style={{ height: '100%', borderRadius: 0, background: ativa ? 'var(--tomate)' : 'var(--abobora)' }} />
                  </div>
                </button>
              )
            })}
            {porCategoria.length > 4 && (
              <button type="button" className="link pequeno" style={{ margin: '6px 8px', minHeight: 32 }} onClick={() => setTodasCats(v => !v)}>
                {todasCats ? 'Mostrar menos' : `Ver todas as ${porCategoria.length} categorias`}
              </button>
            )}
          </div>
        </>
      )}

      <div className="secao" ref={lancamentosRef}>
        <h2 className="subtitulo">{categoriaFiltro ? nomeCat(categoriaFiltro) : modo === 'saiu' ? 'O que saiu' : modo === 'entrou' ? 'O que entrou' : 'Lançamentos'}</h2>
        {categoriaFiltro
          ? <button type="button" className="link pequeno" style={{ color: 'var(--tomate)' }} onClick={() => setCatFiltro({ mes: month, id: null })}>Ver todos ✕</button>
          : <button type="button" className="chip" aria-label="Buscar lançamentos" aria-pressed={verBusca || !!q} onClick={() => { if (verBusca && !q) setVerBusca(false); else setVerBusca(v => !v) }}><Search size={16} /></button>}
      </div>

      {(verBusca || !!q) && !categoriaFiltro && (
        <input className="entrada" type="search" autoFocus value={busca} onChange={e => setBusca(e.target.value)}
          placeholder="Buscar mercado, conta, cartão ou valor…" aria-label="Buscar lançamentos" style={{ minHeight: 42, marginBottom: 10, fontSize: 15 }} />
      )}

      {porDia.length === 0 && (
        <div className="vazio">
          <span className="emoji">{q ? '🔍' : '🪙'}</span>
          {q ? <>Nada encontrado com “{busca}”.</> : <>Nada lançado em {monthName(month)}. Toque em <b>Lançar</b> para anotar o primeiro ganho ou gasto.</>}
        </div>
      )}
      <AnimatePresence initial={false}>
        {porDia.map(([dia, itens]) => (
          <motion.div key={dia} className="dia-anim" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.24, ease: 'easeOut' }}>
            <div className="pequeno" style={{ fontWeight: 750, margin: '0 4px 6px' }}>{dia === today() ? 'Hoje' : dayMonth(dia)}</div>
            <div className="folha-lista">
              <AnimatePresence initial={false}>
                {itens.map(item => (
                  <motion.div key={item.id} className="linha-anim" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.24, ease: 'easeOut' }}>
                    {item.tipo === 'tx' ? <LinhaTx t={item.tx} onClick={() => setAberto(item.tx)} /> : <LinhaPay p={item.pay} />}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      <Lancar open={!!aberto} tx={aberto} onClose={() => setAberto(null)} />
    </>
  )
}

function LinhaPay({ p }: { p: CardPayment }) {
  const s = useStore()
  const cardNome = s.cards.find(k => k.id === p.card_id)?.name ?? 'Cartão'
  const contaNome = p.account_id ? s.accounts.find(a => a.id === p.account_id)?.name : null
  const quem = s.member(p.member_id)
  return (
    <div className="linha">
      <span style={{ fontSize: 22, width: 30, textAlign: 'center' }} aria-hidden>💳</span>
      <div className="meio">
        <div className="nome">Pagou fatura {cardNome}</div>
        <div className="info">fatura de {monthShort(p.month)}{contaNome ? ` · de ${contaNome}` : ''}</div>
      </div>
      {quem && <Adesivo fruit={quem.fruit} size={22} title={quem.name} />}
      <span className="valor sai">− {money(+p.amount)}</span>
    </div>
  )
}

export function LinhaTx({ t, onClick }: { t: Tx; onClick: () => void }) {
  const s = useStore()
  const cat = s.categories.find(k => k.id === t.category_id)
  const card = s.cards.find(k => k.id === t.card_id)
  const conta = s.accounts.find(a => a.id === t.account_id)
  const quem = s.member(t.member_id)
  const meio = t.kind === 'in'
    ? (conta ? `entrou em ${conta.name}` : 'entrada')
    : [
        METHODS.find(m => m.id === t.method)?.label,
        t.method === 'credito' ? card?.name : conta?.name,
        (t.installments ?? 1) > 1 ? `${t.installment}/${t.installments}` : null,
        t.method === 'credito' ? `fatura ${monthShort(t.month)}` : null,
      ].filter(Boolean).join(' · ')
  return (
    <button className="linha" onClick={onClick}>
      <span style={{ fontSize: 24, width: 30, textAlign: 'center' }} aria-hidden>{cat?.emoji ?? (t.kind === 'in' ? '✨' : '📦')}</span>
      <div className="meio">
        <div className="nome">{t.description || cat?.name}</div>
        <div className="info">{meio}</div>
      </div>
      {quem && <Adesivo fruit={quem.fruit} size={22} title={quem.name} />}
      <span className={`valor ${t.kind === 'in' ? 'entra' : 'sai'}`}>{t.kind === 'in' ? '+' : '−'} {money(+t.amount)}</span>
    </button>
  )
}

/* ------------------------------------------------------------------ contas fixas */
/* ------------------------------------------------------------------ para pagar: contas do mês e faturas numa lista só */
function ParaPagar({ month, setMonth, cards, bills, quem, soAbertos = false }: { month: string; setMonth: (m: string) => void; cards: Card[]; bills: Bill[]; quem: string | null; soAbertos?: boolean }) {
  const s = useStore()
  const [pagarConta, setPagarConta] = useState<BillState | null>(null)
  const [editarConta, setEditarConta] = useState<Bill | 'nova' | null>(null)
  const [fatura, setFatura] = useState<Card | null>(null)
  const [pagarFatura, setPagarFatura] = useState<Card | null>(null)
  const [anterior, setAnterior] = useState<Card | null>(null)
  const [editarCartao, setEditarCartao] = useState<Card | 'novo' | null>(null)
  const [aberto, setAberto] = useState<Tx | null>(null)
  const [verPagas, setVerPagas] = useState(false)
  const hoje = today()

  const itens = [
    ...cards.map(k => {
      const f = invoice(k, month, s.txs, s.cardPays)
      const due = dueDate(month, k.due_day)
      return {
        id: `c-${k.id}`, emoji: '💳', nome: `Fatura ${k.name}`, due, pago: f.falta <= 0, valor: f.falta > 0 ? f.falta : f.total,
        info: f.falta <= 0 ? (f.total > 0 ? 'fatura paga ✓' : 'sem compras') : null,
        abrir: () => setFatura(k), pagar: () => setPagarFatura(k),
      }
    }),
    ...billsFor(month, bills, s.txs).map(e => ({
      id: `b-${e.bill.id}`, emoji: e.bill.emoji, nome: e.installment && e.bill.installments ? `${e.bill.name} ${e.installment}/${e.bill.installments}` : e.bill.name,
      due: e.due, pago: !!e.paid, valor: e.paid ? +e.paid.amount : +e.bill.amount,
      info: e.paid ? `paga ${dayMonth(e.paid.occurred_on)} ✓` : null,
      abrir: () => setPagarConta(e), pagar: () => setPagarConta(e),
    })),
  ].sort((a, b) => a.due.getTime() - b.due.getTime())
  const abertos = itens.filter(i => !i.pago)
  const pagos = itens.filter(i => i.pago)
  const carimbos = useSubiu(Object.fromEntries(itens.map(i => [i.id, i.pago ? 1 : 0])), month)

  const linha = (i: typeof itens[number]) => {
    const atrasada = !i.pago && iso(i.due) <= hoje
    return (
      <div className="linha carimbavel" key={i.id} style={i.pago ? { opacity: 0.65 } : undefined}>
        {carimbos.includes(i.id) && <span className="carimbo" aria-hidden>PAGO</span>}
        <button onClick={i.abrir} style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left', minHeight: 48 }}>
          <span style={{ fontSize: 24, width: 30, textAlign: 'center' }} aria-hidden>{i.emoji}</span>
          <span className="meio">
            <span className="nome" style={{ display: 'block' }}>{i.nome}</span>
            <span className="info" style={{ display: 'block', ...(atrasada ? { color: 'var(--tomate)', fontWeight: 750 } : {}) }}>
              {i.info ?? (iso(i.due) === hoje ? 'vence hoje' : atrasada ? `venceu ${dayMonth(iso(i.due))}` : `vence ${dayMonth(iso(i.due))}`)}
            </span>
          </span>
          <span className="valor num">{money(i.valor)}</span>
        </button>
        {!i.pago && <button className="btn pequeno banana" style={{ flex: 'none' }} onClick={i.pagar}>Pagar</button>}
      </div>
    )
  }

  return (
    <>
      <div className="secao">
        <h2 className="subtitulo">Para pagar</h2>
        {itens.length > 0 && <span className="pequeno num" style={{ fontWeight: 750, color: abertos.length ? 'var(--tomate)' : 'var(--folha)' }}>
          {abertos.length ? `falta ${money(abertos.reduce((a, i) => a + i.valor, 0))}` : 'tudo pago ✓'}
        </span>}
      </div>
      {itens.length === 0 && <div className="vazio"><span className="emoji">🧾</span>Cadastre as contas fixas (aluguel, luz…) e os cartões: elas aparecem aqui todo mês para pagar.</div>}
      {(abertos.length > 0 || verPagas) && (
        <div className="folha-lista">
          {abertos.map(linha)}
          {verPagas && !soAbertos && pagos.map(linha)}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 10 }}>
        {pagos.length > 0 && !soAbertos && (
          <button className="link pequeno" style={{ minHeight: 36, marginRight: 'auto' }} onClick={() => setVerPagas(v => !v)}>
            {verPagas ? 'Esconder as pagas' : `Ver as pagas (${pagos.length})`}
          </button>
        )}
        <button className="btn pequeno fantasma" style={{ marginLeft: pagos.length ? 0 : 'auto' }} onClick={() => setEditarConta('nova')}>+ Conta fixa</button>
        <button className="btn pequeno fantasma" onClick={() => setEditarCartao('novo')}>+ Cartão</button>
      </div>

      {cards.length > 0 && !soAbertos && (
        <>
          <div className="secao"><h2 className="subtitulo">{cards.length > 1 ? 'Cartões' : 'Cartão'}</h2></div>
          <div style={{ display: 'grid', gap: 12 }}>
            {cards.map(k => {
              const f = invoice(k, month, s.txs, s.cardPays)
              const n = s.txs.filter(t => t.card_id === k.id && t.month === month).length
              const atual = invoiceMonth(today(), k)
              const usado = [...new Set(s.txs.filter(t => t.card_id === k.id && t.month >= atual).map(t => t.month))]
                .reduce((a, m) => a + invoice(k, m, s.txs, s.cardPays).falta, 0)
              return (
                <div key={k.id} className={`cartao cor-${k.color}`}>
                  <button onClick={() => setFatura(k)} aria-label={`Ver as compras do ${k.name}`} style={{ textAlign: 'left', position: 'relative', zIndex: 1, display: 'grid', gap: 2, width: '100%' }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <b style={{ fontSize: 18 }}>{k.name}</b>
                      <span className="pequeno" style={{ opacity: 0.85 }}>vence {venceEm(k, month)}</span>
                    </span>
                    <span className="pequeno" style={{ opacity: 0.9, marginTop: 6 }}>{f.falta > 0 ? `Fatura de ${monthShort(month)} · falta pagar` : f.total > 0 ? `Fatura de ${monthShort(month)} paga ✓` : `Nenhuma compra na fatura de ${monthShort(month)}`}</span>
                    <span className="cabe"><Cartaz value={f.falta > 0 ? f.falta : f.total} size="g" /></span>
                    <span className="pequeno" style={{ opacity: 0.9, fontWeight: 700 }}>{n ? `ver ${n === 1 ? 'a compra' : `as ${n} compras`} ›` : 'abrir ›'}</span>
                  </button>
                  {k.limit_amount ? (
                    <div style={{ marginTop: 10, position: 'relative', zIndex: 1 }}>
                      <div className="barrinha"><i style={{ width: `${Math.min(100, (usado / +k.limit_amount) * 100)}%` }} /></div>
                      <div className="pequeno" style={{ opacity: 0.85, marginTop: 4 }}>livre no limite: {money(Math.max(0, +k.limit_amount - usado))}</div>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </>
      )}

      <Sheet open={!!fatura} onClose={() => setFatura(null)} title={fatura ? `${fatura.name} · fatura de ${monthShort(month)}` : ''}>
        {fatura && (() => {
          const f = invoice(fatura, month, s.txs, s.cardPays)
          const doMes = s.txs.filter(t => t.card_id === fatura.id && t.month === month)
          return (
            <>
              <div className={`bloco ${f.falta > 0 ? 'tomate' : 'folha'}`}>
                <div className="pequeno" style={{ fontWeight: 700 }}>{f.falta > 0 ? 'Falta pagar' : f.total > 0 ? 'Fatura paga ✓' : 'Sem compras'} · vence {venceEm(fatura, month)}</div>
                <div className="cabe"><Cartaz value={f.falta > 0 ? f.falta : f.total} size="g" /></div>
                {f.pago > 0 && f.falta > 0 && <div className="pequeno" style={{ opacity: 0.9 }}>fatura {money(f.total)} · já pago {money(f.pago)}</div>}
              </div>
              {f.falta > 0 && (
                <button className="btn folha cheio" style={{ marginTop: 12 }} onClick={() => setPagarFatura(fatura)}>Pagar fatura · {money(f.falta)}</button>
              )}
              <div className="campo"><span>Compras desta fatura</span>
                {doMes.length ? <div className="folha-lista" style={{ boxShadow: 'none', border: '1px solid var(--linha)' }}>{doMes.map(t => <LinhaTx key={t.id} t={t} onClick={() => setAberto(t)} />)}</div>
                  : <p className="leve" style={{ margin: 0 }}>Nenhuma compra nesta fatura.</p>}
              </div>
              {f.pagos.length > 0 && (
                <div className="campo"><span>Pagamentos feitos</span>
                  <div className="folha-lista" style={{ boxShadow: 'none', border: '1px solid var(--linha)' }}>
                    {f.pagos.map(p => (
                      <div className="linha" key={p.id} style={{ minHeight: 50 }}>
                        <span aria-hidden>✅</span>
                        <div className="meio"><div className="nome">{money(+p.amount)}</div>
                          <div className="info">{dayMonth(p.paid_on)} · {s.memberName(p.member_id)}{p.account_id ? ` · ${s.accounts.find(a => a.id === p.account_id)?.name ?? ''}` : ''}</div></div>
                        <button className="chip" onClick={() => desfazerPagamento(p.id)} style={{ minHeight: 34 }}>Desfazer</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <ProximosVencimentos card={fatura} depoisDe={month} onAbrir={setAberto} />
              <div className="acoes">
                <button className="btn fantasma" onClick={() => setAnterior(fatura)}>+ Valor de antes do app</button>
                <button className="btn fantasma" onClick={() => { setEditarCartao(fatura); setFatura(null) }}>Editar cartão</button>
              </div>
            </>
          )
        })()}
      </Sheet>
      <PagarFatura cartao={pagarFatura} month={month} onClose={() => setPagarFatura(null)} onSucesso={() => { setPagarFatura(null); setFatura(null) }} />
      <ValorAnterior cartao={anterior} month={month} onClose={() => setAnterior(null)} onSucesso={() => { setAnterior(null); setFatura(null) }} />
      <EditarCartao cartao={editarCartao} dono={quem} onClose={() => setEditarCartao(null)} />
      <PagarConta estado={pagarConta} month={month} onClose={() => setPagarConta(null)} onEditar={b => { setPagarConta(null); setEditarConta(b) }} />
      <EditarConta conta={editarConta} month={month} onCriouMes={setMonth} onClose={() => setEditarConta(null)} />
      <Lancar open={!!aberto} tx={aberto} onClose={() => setAberto(null)} />
    </>
  )

  async function desfazerPagamento(id: string) {
    const { error } = await supabase.from('card_payments').delete().eq('id', id)
    if (error) return s.toast(say(error), 'erro')
    s.toast('Pagamento desfeito'); await s.reload()
  }
}

export function PagarConta({ estado, month, onClose, onEditar }: { estado: BillState | null; month: string; onClose: () => void; onEditar?: (b: Bill) => void }) {
  const s = useStore()
  const c = useCents(0)
  const [salvando, setSalvando] = useState(false)
  const [id, setId] = useState<string | null>(null)
  const [metodo, setMetodo] = useState<Method>('pix')
  const [quem, setQuem] = useState<string | null>(null)
  const [conta, setConta] = useState<string | null>(null)
  const [cartao, setCartao] = useState<string | null>(null)
  const [data, setData] = useState<string | null>(null)
  const [painel, setPainel] = useState<'meio' | 'quem' | null>(null)
  const cards = s.cards.filter(k => !k.archived)
  if (estado && id !== estado.bill.id) {
    setId(estado.bill.id); c.set(+estado.bill.amount); setQuem(s.me?.user_id ?? null); setConta(contaPadrao(s.accounts, s.me?.user_id))
    // repete a forma de pagamento da última vez (conta cobrada no cartão já abre no cartão)
    const ultima = s.txs.filter(t => t.bill_id === estado.bill.id).sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))[0]
    const noCartao = ultima?.method === 'credito' && cards.length > 0
    setMetodo(noCartao ? 'credito' : ultima && ultima.method !== 'vale' && ultima.method !== 'credito' ? ultima.method : 'pix')
    setCartao(cards.find(k => k.id === ultima?.card_id)?.id ?? cards[0]?.id ?? null)
    setData(null)
    setPainel(null)
    setSalvando(false)
  }
  if (!estado && id) setId(null)
  const card = metodo === 'credito' ? cards.find(k => k.id === cartao) : undefined
  // no cartão, a cobrança parte do vencimento (ajustável dentro do mês da conta) e vai para a fatura daquele dia
  const vence = estado ? iso(dueDate(month, estado.bill.due_day)) : today()
  const dia = data ?? (metodo === 'credito' ? vence : today())
  const fatura = card ? invoiceMonth(dia, card) : null
  const contaEfetiva = metodo === 'credito' || metodo === 'dinheiro' ? null : conta
  const avisoSaldo = alertaSaldoInsuficiente(contaEfetiva, c.value, s.accounts, s.txs, s.cardPays, s.transfers)
  const pagar = async () => {
    if (salvando || !estado || c.value <= 0) return
    // o mês da conta paga no cartão sai do dia da cobrança, então ele precisa ficar no mês da conta
    if (card && monthOf(dia) !== month) return s.toast(`A cobrança precisa ser em ${monthName(month)}`, 'erro')
    setSalvando(true)
    try {
      const contasCat = s.categories.find(k => k.kind === 'out' && k.name === 'Contas')
      const desc = estado.bill.installments && estado.installment
        ? `${estado.bill.name} (${estado.installment}/${estado.bill.installments})`
        : estado.bill.name
      const { error } = await supabase.from('transactions').insert({
        kind: 'out', amount: c.value, description: desc, category_id: estado.bill.category_id ?? contasCat?.id ?? null,
        member_id: quem, method: metodo, bill_id: estado.bill.id,
        ...(card && fatura
          ? { occurred_on: dia, month: fatura, card_id: card.id, account_id: null, installment: 1, installments: 1 }
          : { occurred_on: dia, month, account_id: contaEfetiva }),
      })
      if (error) {
        setSalvando(false)
        return s.toast(say(error), 'erro')
      }
      if (estado.bill.variable) await supabase.from('bills').update({ amount: c.value }).eq('id', estado.bill.id)
      s.toast(`${estado.bill.name} paga`)
      await s.reload(); onClose()
    } catch {
      setSalvando(false)
      s.toast('Erro ao pagar conta', 'erro')
    }
  }
  const desfazer = async () => {
    if (!estado?.paid) return
    const { error } = await supabase.from('transactions').delete().eq('id', estado.paid.id)
    if (error) return s.toast(say(error), 'erro')
    s.toast('Pagamento desfeito'); await s.reload(); onClose()
  }
  return (
    <Sheet open={!!estado} onClose={salvando ? () => {} : onClose} title={estado ? `${estado.bill.emoji} ${estado.bill.name}` : ''}>
      {estado?.paid ? (
        <>
          <p>{estado.paid.card_id
            ? <>No cartão {s.cards.find(k => k.id === estado.paid!.card_id)?.name ?? ''}, fatura de {monthShort(estado.paid.month)}, por {s.memberName(estado.paid.member_id)}: </>
            : <>Paga em {dayMonth(estado.paid.occurred_on)} por {s.memberName(estado.paid.member_id)}: </>}<b>{money(+estado.paid.amount)}</b>.</p>
          <button className="btn fantasma cheio" onClick={desfazer}>Desfazer pagamento</button>
        </>
      ) : (
        <>
          <p className="leve pequeno" style={{ margin: 0, textAlign: 'center' }}>{estado?.bill.variable ? 'Confira o valor da conta deste mês.' : 'Valor de sempre. Ajuste se veio diferente.'}</p>
          <div className="visor sai cabe"><Cartaz value={c.value} size="g" /></div>
          <Teclado onKey={salvando ? () => {} : c.press} />
          <div className="atalhos-pag">
            <button type="button" aria-expanded={painel === 'meio'} onClick={() => setPainel(p => p === 'meio' ? null : 'meio')}>
              {metodo === 'credito'
                ? `💳 ${card?.name ?? 'Cartão'}`
                : `${METHODS.find(m => m.id === metodo)?.label ?? metodo}${contaEfetiva ? ` · ${s.accounts.find(a => a.id === contaEfetiva)?.name ?? ''}` : ''}`}
            </button>
            <button type="button" aria-expanded={painel === 'quem'} onClick={() => setPainel(p => p === 'quem' ? null : 'quem')}>
              {s.memberName(quem) || 'Pessoa'} · {dia === today() ? 'Hoje' : dayMonth(dia)}
            </button>
          </div>
          {(painel === 'meio' || (metodo === 'credito' && !card)) && (
            <div className="detalhes-pag">
              <div className="campo"><span>Pago com</span>
                <div className="chips">{METHODS.filter(m => m.id !== 'vale' && (m.id !== 'credito' || cards.length)).map(m => <button key={m.id} className="chip" aria-pressed={metodo === m.id} onClick={() => { if (!salvando) { setMetodo(m.id as Method); setData(null); if (m.id === 'dinheiro') setConta(null); else if (!conta) setConta(contaPadrao(s.accounts, quem)) } }}>{m.label}</button>)}</div>
                {metodo === 'credito' && (
                  <>
                    <div className="chips" style={{ marginTop: 8 }}>
                      {cards.map(k => <button key={k.id} className="chip" aria-pressed={cartao === k.id} onClick={() => !salvando && setCartao(k.id)}>💳 {k.name}</button>)}
                    </div>
                    {fatura && <p className="leve pequeno" style={{ margin: '8px 0 0' }}>Cobrança dia {dayMonth(dia)}, entra na fatura de {monthShort(fatura)}.</p>}
                  </>
                )}
              </div>
              {metodo !== 'credito' && metodo !== 'dinheiro' && <EscolherConta value={conta} onChange={salvando ? () => {} : setConta} titulo="Saiu de qual conta" />}
            </div>
          )}
          {painel === 'quem' && (
            <div className="detalhes-pag">
              <div className="campo"><span>Quem pagou</span>
                <div className="chips">{s.members.map(m => <button key={m.user_id} className="chip" aria-pressed={quem === m.user_id} onClick={() => { if (!salvando) { setQuem(m.user_id); setConta(metodo === 'dinheiro' ? null : contaPadrao(s.accounts, m.user_id)) } }}><Adesivo fruit={m.fruit} size={20} /> {m.name}</button>)}</div>
              </div>
              <label className="campo"><span>{metodo === 'credito' ? 'Cobrada em' : 'Paga em'}</span>
                <input className="entrada" type="date" value={dia} onChange={e => !salvando && setData(e.target.value || null)}
                  min={metodo === 'credito' ? month : undefined} max={metodo === 'credito' ? iso(dueDate(month, 31)) : undefined} /></label>
            </div>
          )}
          {c.value > 0 && avisoSaldo && <p className="aviso">{avisoSaldo}</p>}
          <button className="btn cheio" style={{ marginTop: 6 }} onClick={pagar} disabled={c.value <= 0 || salvando || (metodo === 'credito' && !card)}>
            {salvando ? 'Salvando…' : metodo === 'credito' ? `Lançar no cartão · ${money(c.value)}` : `Pagar · ${money(c.value)}`}
          </button>
        </>
      )}
      {onEditar && estado && <button className="btn fantasma cheio" style={{ marginTop: 10 }} disabled={salvando} onClick={() => onEditar(estado.bill)}>Editar ou encerrar esta conta</button>}
    </Sheet>
  )
}

const EMOJIS_CONTA = ['🧾', '✈️', '🏠', '💡', '💧', '📶', '📱', '🔥', '🚗', '🏥', '🎓', '📺', '🏋️', '🐾']
function EditarConta({ conta, month, onCriouMes, onClose }: { conta: Bill | 'nova' | null; month: string; onCriouMes: (m: string) => void; onClose: () => void }) {
  const s = useStore()
  const c = useCents(0)
  const [salvando, setSalvando] = useState(false)
  const [chave, setChave] = useState<string | null>(null)
  const [parcelada, setParcelada] = useState(false)
  const [parcelas, setParcelas] = useState(10)
  const [primeiroVenc, setPrimeiroVenc] = useState(today())
  const [f, setF] = useState({ name: '', emoji: '🧾', due_day: 10, variable: false, category_id: null as string | null, owner: null as string | null })
  const k = conta === 'nova' ? 'nova' : conta?.id ?? null
  if (k && chave !== k) {
    setChave(k); setSalvando(false)
    if (conta === 'nova' || !conta) {
      setParcelada(false); setParcelas(10); setPrimeiroVenc(today())
      setF({ name: '', emoji: '🧾', due_day: 10, variable: false, category_id: null, owner: null }); c.set(0)
    } else {
      const p = !!(conta.start_month && conta.installments)
      setParcelada(p); setParcelas(conta.installments ?? 10)
      setPrimeiroVenc(conta.start_month ? iso(dueDate(conta.start_month, conta.due_day)) : today())
      setF({ name: conta.name, emoji: conta.emoji, due_day: conta.due_day, variable: conta.variable, category_id: conta.category_id, owner: conta.owner ?? null })
      c.set(p ? +conta.amount * (conta.installments ?? 1) : +conta.amount)
    }
  }
  if (!k && chave) setChave(null)
  const nParcelas = Math.max(2, Math.min(120, Math.round(parcelas || 2)))
  const valorParcela = parcelada && nParcelas > 0 ? Math.round(c.cents / nParcelas) / 100 : c.value
  const dataInicio = primeiroVenc || today()
  const mesInicio = monthOf(dataInicio)
  const diaVenc = Math.min(31, Math.max(1, Number(dataInicio.slice(8, 10)) || 1))

  const salvar = async () => {
    if (salvando) return
    if (!f.name.trim()) return s.toast('Dê um nome para a conta', 'erro')
    if (parcelada && c.value <= 0) return s.toast('Digite o valor total', 'erro')
    setSalvando(true)
    try {
      const row = {
        name: f.name.trim(),
        emoji: f.emoji,
        amount: parcelada ? valorParcela : c.value,
        due_day: parcelada ? diaVenc : Math.min(31, Math.max(1, f.due_day || 1)),
        variable: parcelada ? false : f.variable,
        category_id: f.category_id,
        owner: f.owner,
        start_month: (parcelada ? mesInicio : null) as string | null,
        installments: (parcelada ? nParcelas : null) as number | null,
      }
      const { error } = conta === 'nova' ? await supabase.from('bills').insert(row) : await supabase.from('bills').update(row).eq('id', (conta as Bill).id)
      if (error) { setSalvando(false); return s.toast(say(error), 'erro') }
      if (parcelada) {
        s.toast(`${f.name.trim()} · ${nParcelas}× de ${money(valorParcela)} (1ª em ${dayMonth(dataInicio)})`)
        if (conta === 'nova' && mesInicio !== month) onCriouMes(mesInicio)
      }
      await s.reload(); onClose()
    } catch {
      setSalvando(false); s.toast('Erro ao salvar conta', 'erro')
    }
  }
  const arquivar = async () => {
    if (!conta || conta === 'nova' || salvando) return
    setSalvando(true)
    try {
      const { error } = await supabase.from('bills').update({ active: false }).eq('id', conta.id)
      if (error) { setSalvando(false); return s.toast(say(error), 'erro') }
      s.toast(`${conta.name} não aparece mais nos próximos meses`); await s.reload(); onClose()
    } catch {
      setSalvando(false)
    }
  }
  return (
    <Sheet open={!!conta} onClose={salvando ? () => {} : onClose} title={conta === 'nova' ? (parcelada ? 'Nova conta parcelada' : 'Nova conta fixa') : 'Editar conta'}>
      <div className="segmento" style={{ marginBottom: 8 }}>
        <button type="button" aria-pressed={!parcelada} onClick={() => !salvando && setParcelada(false)}>Fixa todo mês</button>
        <button type="button" aria-pressed={parcelada} onClick={() => !salvando && setParcelada(true)}>Parcelada</button>
      </div>
      <label className="campo"><span>Nome</span><input className="entrada" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder={parcelada ? 'Viagem, curso, móveis…' : 'Aluguel, luz, internet…'} disabled={salvando} /></label>
      <div className="chips" style={{ marginTop: 10 }}>{EMOJIS_CONTA.map(e => <button key={e} className="chip" aria-pressed={f.emoji === e} onClick={() => !salvando && setF({ ...f, emoji: e })} style={{ fontSize: 20 }}>{e}</button>)}</div>
      {parcelada && <p className="pequeno leve" style={{ margin: '10px 0 -8px', textAlign: 'center', fontWeight: 700 }}>Valor total</p>}
      <div className="visor sai cabe"><Cartaz value={c.value} size="g" /></div>
      {parcelada && c.value > 0 && (
        <p className="pequeno num" style={{ margin: '-6px 0 8px', textAlign: 'center', fontWeight: 750, color: 'var(--tinta)' }}>
          {nParcelas}× de {money(valorParcela)}
        </p>
      )}
      <Teclado onKey={salvando ? () => {} : c.press} />
      {parcelada ? (
        <>
          <div className="lado">
            <label className="campo"><span>Parcelas</span>
              <input className="entrada num" type="number" min={2} max={120} inputMode="numeric" value={parcelas} onChange={e => setParcelas(Number(e.target.value))} disabled={salvando} /></label>
            <label className="campo"><span>1º vencimento</span>
              <input className="entrada" type="date" value={primeiroVenc} onChange={e => setPrimeiroVenc(e.target.value || today())} disabled={salvando} /></label>
          </div>
          <p className="pequeno leve" style={{ margin: '8px 2px 0' }}>
            Vence todo dia {diaVenc} · de {monthShort(mesInicio)} até {monthShort(addMonths(mesInicio, nParcelas - 1))}. Depois da última, some sozinha.
          </p>
        </>
      ) : (
        <div className="lado">
          <label className="campo"><span>Vence todo dia</span>
            <input className="entrada num" type="number" min={1} max={31} inputMode="numeric" value={f.due_day} onChange={e => setF({ ...f, due_day: Number(e.target.value) })} disabled={salvando} /></label>
          <label className="campo" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 40 }}>
            <input type="checkbox" checked={f.variable} onChange={e => setF({ ...f, variable: e.target.checked })} style={{ width: 22, height: 22 }} disabled={salvando} />
            <span style={{ margin: 0 }}>Valor muda</span></label>
        </div>
      )}
      <DeQuem value={f.owner} onChange={owner => !salvando && setF({ ...f, owner })} />
      <div className="campo"><span>Categoria</span>
        <div className="chips">{s.categories.filter(x => x.kind === 'out' && !x.archived).map(x => <button key={x.id} className="chip" aria-pressed={f.category_id === x.id} onClick={() => !salvando && setF({ ...f, category_id: x.id })}>{x.emoji} {x.name}</button>)}</div>
      </div>
      <div className="acoes">
        {conta !== 'nova' && <button className="btn fantasma" onClick={arquivar} disabled={salvando}>Encerrar conta</button>}
        <button className="btn" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </Sheet>
  )
}

/* ------------------------------------------------------------------ cartões */
const venceEm = (card: Card, mes: string) => `${dueDate(mes, card.due_day).getDate()} ${monthShort(mes)}`

/** As faturas seguintes que ainda vão vencer, com as compras e parcelas de cada uma */
function ProximosVencimentos({ card, depoisDe, onAbrir }: { card: Card; depoisDe: string; onAbrir: (t: Tx) => void }) {
  const s = useStore()
  const hoje = today()
  const doCartao = s.txs.filter(t => t.card_id === card.id && t.kind === 'out')
  const meses = [...new Set(doCartao.map(t => t.month))].filter(m => m > depoisDe && iso(dueDate(m, card.due_day)) >= hoje).sort()
  if (!meses.length) return null
  const total = meses.reduce((a, m) => a + invoice(card, m, s.txs, s.cardPays).falta, 0)
  return (
    <div className="campo">
      <span>Próximas faturas · {money(total)}</span>
      <div className="folha-lista" style={{ boxShadow: 'none', border: '1px solid var(--linha)' }}>
        {meses.map(m => {
          const f = invoice(card, m, s.txs, s.cardPays)
          const compras = doCartao.filter(t => t.month === m).sort((a, b) => +b.amount - +a.amount)
          return (
            <details className="venc" key={m}>
              <summary>
                <div className="meio">
                  <div className="nome">Vence {venceEm(card, m)}</div>
                  <div className="info">{compras.length} {compras.length === 1 ? 'compra' : 'compras'}{f.pago > 0 && f.falta > 0 ? ` · já pago ${money(f.pago)}` : ''}</div>
                </div>
                {f.falta === 0 ? <span className="status paga">✓ paga</span> : <span className="valor">{money(f.falta)}</span>}
              </summary>
              {compras.map(t => {
                const n = t.installments ?? 1
                return (
                  <button className="linha" key={t.id} onClick={() => onAbrir(t)}>
                    <div className="meio">
                      <div className="nome" style={{ whiteSpace: 'normal' }}>{t.description}</div>
                      <div className="info">
                        {n > 1 ? `parcela ${t.installment}/${n}${t.installment !== n ? ` · última em ${monthShort(addMonths(m, n - (t.installment ?? 1)))}` : ' · última'}` : 'à vista'}
                      </div>
                    </div>
                    <span className="valor">{money(+t.amount)}</span>
                  </button>
                )
              })}
            </details>
          )
        })}
      </div>
    </div>
  )
}

/** Pagar fatura: o valor sai da conta escolhida e abate do que falta na fatura */
export function PagarFatura({ cartao, month, onClose, onSucesso }: { cartao: Card | null; month: string; onClose: () => void; onSucesso?: () => void }) {
  const s = useStore()
  const c = useCents(0)
  const [salvando, setSalvando] = useState(false)
  const [confirmadoPara, setConfirmadoPara] = useState('')
  const [id, setId] = useState<string | null>(null)
  const [quem, setQuem] = useState<string | null>(null)
  const [conta, setConta] = useState<string | null>(null)
  const [dia, setDia] = useState(today())
  const [painel, setPainel] = useState<'conta' | 'dia' | null>(null)
  if (cartao && id !== cartao.id) {
    setId(cartao.id); c.set(invoice(cartao, month, s.txs, s.cardPays).falta)
    setQuem(s.me?.user_id ?? null); setConta(contaPadrao(s.accounts, s.me?.user_id)); setDia(today())
    setSalvando(false); setConfirmadoPara(''); setPainel(null)
  }
  if (!cartao && id) setId(null)
  const falta = cartao ? invoice(cartao, month, s.txs, s.cardPays).falta : 0
  const avisos = [
    alertaDuplicataFatura(cartao?.id ?? null, c.value, dia, s.cardPays),
    alertaSaldoInsuficiente(conta, c.value, s.accounts, s.txs, s.cardPays, s.transfers),
  ].filter(Boolean) as string[]
  const chaveAvisos = avisos.join('|')
  const precisaConfirmar = avisos.length > 0 && confirmadoPara !== chaveAvisos

  const pagar = async () => {
    if (salvando || !cartao || c.value <= 0) return
    if (precisaConfirmar) { setConfirmadoPara(chaveAvisos); return }
    setSalvando(true)
    try {
      const { error } = await supabase.from('card_payments').insert({ card_id: cartao.id, account_id: conta, amount: c.value, month, paid_on: dia, member_id: quem })
      if (error) {
        setSalvando(false)
        return s.toast(say(error), 'erro')
      }
      const resto = Math.max(0, falta - c.value)
      s.toast(resto > 0 ? `Pago ${money(c.value)} · faltam ${money(resto)}` : `Fatura do ${cartao.name} paga com sucesso!`)
      await s.reload()
      if (onSucesso) onSucesso()
      else onClose()
    } catch {
      setSalvando(false)
      s.toast('Erro ao registrar pagamento', 'erro')
    }
  }
  return (
    <Sheet open={!!cartao} onClose={salvando ? () => {} : onClose} title={cartao ? `Pagar ${cartao.name}` : ''}>
      <p className="leve pequeno" style={{ margin: 0, textAlign: 'center' }}>Falta {money(falta)} na fatura de {monthName(month)}</p>
      <div className="visor entra cabe"><Cartaz value={c.value} size="g" /></div>
      <Teclado onKey={salvando ? () => {} : c.press} />
      <div className="atalhos-pag">
        <button type="button" aria-expanded={painel === 'conta'} onClick={() => setPainel(p => p === 'conta' ? null : 'conta')}>
          {conta ? (s.accounts.find(a => a.id === conta)?.name ?? 'Conta') : 'Sem conta'} · {s.memberName(quem)}
        </button>
        <button type="button" aria-expanded={painel === 'dia'} onClick={() => setPainel(p => p === 'dia' ? null : 'dia')}>
          {dia === today() ? 'Pago hoje' : `Pago ${dayMonth(dia)}`}
        </button>
      </div>
      {(painel === 'conta' || !conta) && (
        <div className="detalhes-pag">
          <div className="campo"><span>Quem pagou</span>
            <div className="chips">{s.members.map(m => <button key={m.user_id} className="chip" aria-pressed={quem === m.user_id} onClick={() => { if (!salvando) { setQuem(m.user_id); setConta(contaPadrao(s.accounts, m.user_id)) } }}><Adesivo fruit={m.fruit} size={20} /> {m.name}</button>)}</div>
          </div>
          <EscolherConta value={conta} onChange={salvando ? () => {} : setConta} titulo="Saiu de qual conta" />
        </div>
      )}
      {painel === 'dia' && (
        <div className="detalhes-pag">
          <label className="campo"><span>Dia do pagamento</span><input className="entrada" type="date" value={dia} onChange={e => setDia(e.target.value || today())} disabled={salvando} /></label>
        </div>
      )}
      {c.value > 0 && avisos.map((msg, i) => <p key={i} className="aviso">{msg}</p>)}
      <button className="btn cheio" style={{ marginTop: 6 }} onClick={pagar} disabled={c.value <= 0 || salvando}>
        {salvando ? 'Salvando…' : precisaConfirmar ? 'Confira o aviso · toque de novo para pagar' : `Pagar · ${money(c.value)}`}
      </button>
    </Sheet>
  )
}

/** Valor que já estava na fatura antes de usar o app (entra como uma compra só) */
function ValorAnterior({ cartao, month, onClose, onSucesso }: { cartao: Card | null; month: string; onClose: () => void; onSucesso?: () => void }) {
  const s = useStore()
  const c = useCents(0)
  const [salvando, setSalvando] = useState(false)
  const [id, setId] = useState<string | null>(null)
  if (cartao && id !== cartao.id) { setId(cartao.id); c.set(0); setSalvando(false) }
  if (!cartao && id) setId(null)
  const salvar = async () => {
    if (salvando || !cartao || c.value <= 0) return
    setSalvando(true)
    try {
      const { error } = await supabase.from('transactions').insert({
        kind: 'out', amount: c.value, description: 'Valor de antes do app', method: 'credito', card_id: cartao.id,
        month, occurred_on: today(), installment: 1, installments: 1, member_id: null,
      })
      if (error) {
        setSalvando(false)
        return s.toast(say(error), 'erro')
      }
      s.toast(`${money(c.value)} somado à fatura de ${monthShort(month)}`)
      await s.reload()
      if (onSucesso) onSucesso()
      else onClose()
    } catch {
      setSalvando(false)
      s.toast('Erro ao somar à fatura', 'erro')
    }
  }
  return (
    <Sheet open={!!cartao} onClose={salvando ? () => {} : onClose} title="Valor de antes do app">
      <p className="leve pequeno" style={{ margin: 0 }}>
        Quanto já estava na fatura de {monthName(month)} do {cartao?.name} antes de vocês começarem a lançar aqui.
        Tem parcelas para os próximos meses? Troque o mês no topo e lance a de cada fatura.
      </p>
      <div className="visor sai cabe"><Cartaz value={c.value} size="g" /></div>
      <Teclado onKey={salvando ? () => {} : c.press} />
      <button className="btn cheio" style={{ marginTop: 20 }} onClick={salvar} disabled={c.value <= 0 || salvando}>
        {salvando ? 'Salvando…' : 'Somar à fatura'}
      </button>
    </Sheet>
  )
}

function EditarCartao({ cartao, dono, onClose }: { cartao: Card | 'novo' | null; dono: string | null; onClose: () => void }) {
  const s = useStore()
  const [salvando, setSalvando] = useState(false)
  const [chave, setChave] = useState<string | null>(null)
  const [f, setF] = useState({ name: '', color: 'berinjela', closing_day: 3, due_day: 10, limit: '', owner: null as string | null })
  const k = cartao === 'novo' ? 'novo' : cartao?.id ?? null
  if (k && chave !== k) {
    setChave(k)
    setF(cartao && cartao !== 'novo'
      ? { name: cartao.name, color: cartao.color, closing_day: cartao.closing_day, due_day: cartao.due_day, limit: cartao.limit_amount ? String(cartao.limit_amount) : '', owner: cartao.owner ?? null }
      : { name: '', color: 'berinjela', closing_day: 3, due_day: 10, limit: '', owner: dono })
    setSalvando(false)
  }
  if (!k && chave) setChave(null)
  const salvar = async () => {
    if (salvando) return
    if (!f.name.trim()) return s.toast('Dê um nome para o cartão', 'erro')
    setSalvando(true)
    try {
      const row = { name: f.name.trim(), color: f.color, owner: f.owner, closing_day: f.closing_day, due_day: f.due_day, limit_amount: f.limit ? Number(f.limit.replace(/\./g, '').replace(',', '.')) : null }
      const { error } = cartao === 'novo' ? await supabase.from('cards').insert(row) : await supabase.from('cards').update(row).eq('id', (cartao as Card).id)
      if (error) { setSalvando(false); return s.toast(say(error), 'erro') }
      await s.reload(); onClose()
    } catch {
      setSalvando(false)
      s.toast('Erro ao salvar cartão', 'erro')
    }
  }
  const arquivar = async () => {
    if (!cartao || cartao === 'novo' || salvando) return
    setSalvando(true)
    try {
      await supabase.from('cards').update({ archived: true }).eq('id', cartao.id)
      await s.reload(); onClose()
    } catch {
      setSalvando(false)
    }
  }
  return (
    <Sheet open={!!cartao} onClose={salvando ? () => {} : onClose} title={cartao === 'novo' ? 'Novo cartão' : 'Editar cartão'}>
      <label className="campo"><span>Nome</span><input className="entrada" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Nubank, Inter, Caixa…" disabled={salvando} /></label>
      <DeQuem value={f.owner} onChange={owner => !salvando && setF({ ...f, owner })} />
      <div className="campo"><span>Cor</span>
        <div className="chips">{CARD_COLORS.map(c => <button key={c} aria-label={c} aria-pressed={f.color === c} onClick={() => !salvando && setF({ ...f, color: c })}
          className={`cor-${c}`} style={{ width: 40, height: 40, borderRadius: 0, outline: f.color === c ? '3px solid var(--tinta)' : 'none', outlineOffset: 2 }} />)}</div>
      </div>
      <div className="lado">
        <label className="campo"><span>Fecha dia</span><input className="entrada num" type="number" min={1} max={31} inputMode="numeric" value={f.closing_day} onChange={e => setF({ ...f, closing_day: Number(e.target.value) })} disabled={salvando} /></label>
        <label className="campo"><span>Vence dia</span><input className="entrada num" type="number" min={1} max={31} inputMode="numeric" value={f.due_day} onChange={e => setF({ ...f, due_day: Number(e.target.value) })} disabled={salvando} /></label>
      </div>
      <label className="campo"><span>Limite (opcional)</span><input className="entrada num" inputMode="decimal" value={f.limit} onChange={e => setF({ ...f, limit: e.target.value })} placeholder="5.000,00" disabled={salvando} /></label>
      <p className="pequeno leve">Compras no dia do fechamento ou depois entram na fatura seguinte.</p>
      <div className="acoes">
        {cartao !== 'novo' && <button className="btn fantasma" onClick={arquivar} disabled={salvando}>Tirar cartão</button>}
        <button className="btn" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </Sheet>
  )
}

/* ------------------------------------------------------------------ caixinhas */
const COR_POTE: Record<string, string> = { abobora: 'var(--abobora)', folha: 'var(--folha)', tomate: 'var(--tomate)', uva: 'var(--uva)', banana: 'var(--banana)', melancia: 'var(--melancia)' }
function Pote({ pct, color }: { pct: number; color: string }) {
  const clip = useId()
  return (
    <svg className="pote" viewBox="0 0 74 88" aria-hidden>
      <rect x="16" y="2" width="42" height="10" rx="4" fill="var(--tinta)" />
      <path d="M12 16h50a6 6 0 0 1 6 6v54a10 10 0 0 1-10 10H16A10 10 0 0 1 6 76V22a6 6 0 0 1 6-6z" fill="var(--chao)" stroke="var(--tinta)" strokeWidth="3" />
      <clipPath id={clip}><path d="M12 18h50a4 4 0 0 1 4 4v54a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8V22a4 4 0 0 1 4-4z" /></clipPath>
      <g clipPath={`url(#${clip})`}>
        <motion.rect x="6" y="18" width="62" height="66" fill={COR_POTE[color] ?? 'var(--abobora)'}
          style={{ originY: 1 }}
          initial={{ scaleY: 0 }} animate={{ scaleY: Math.max(pct, pct > 0 ? 0.04 : 0) }} transition={{ type: 'spring', damping: 16, stiffness: 90 }} />
      </g>
    </svg>
  )
}

function Caixinhas({ month, goals, quem }: { month: string; goals: Goal[]; quem: string }) {
  const s = useStore()
  const [mexer, setMexer] = useState<Goal | null>(null)
  const [nova, setNova] = useState(false)
  return (
    <>
      <div className="secao"><h2 className="subtitulo">Caixinhas</h2>
        <button className="btn pequeno banana" onClick={() => setNova(true)}>+ Caixinha</button></div>
      {goals.length === 0 && <div className="vazio"><span className="emoji">🫙</span>Separe dinheiro para a viagem, a reserva de emergência, o carro… O que vocês guardam no mês sai da sobra.</div>}
      <div style={{ display: 'grid', gap: 12 }}>
        {goals.map(g => {
          const p = goalProgress(g, s.moves)
          return (
            <button key={g.id} className="bloco papel" onClick={() => setMexer(g)} style={{ display: 'flex', gap: 14, alignItems: 'center', textAlign: 'left' }}>
              <Pote pct={p.pct} color={g.color} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 750 }}>{g.emoji} {g.name}</div>
                <Cartaz value={p.saved} size="m" />
                <div className="pequeno leve">
                  {p.left <= 0 ? 'Chegaram lá! 🎉' : `faltam ${money(p.left)} de ${money(+g.target)}`}
                  {p.perMonth && p.left > 0 ? ` · ${money(p.perMonth)}/mês até ${monthShort(monthOf(parseISO(g.deadline!)))}` : ''}
                </div>
              </div>
            </button>
          )
        })}
      </div>
      <MexerCaixinha goal={mexer} month={month} onClose={() => setMexer(null)} />
      <NovaCaixinha open={nova} dono={quem} onClose={() => setNova(false)} />
    </>
  )
}

function MexerCaixinha({ goal, month, onClose }: { goal: Goal | null; month: string; onClose: () => void }) {
  const s = useStore()
  const c = useCents(0)
  const [salvando, setSalvando] = useState(false)
  const [id, setId] = useState<string | null>(null)
  const [tirar, setTirar] = useState(false)
  if (goal && id !== goal.id) { setId(goal.id); c.set(0); setTirar(false); setSalvando(false) }
  if (!goal && id) setId(null)
  const historico = goal ? s.moves.filter(m => m.goal_id === goal.id).slice(0, 8) : []
  const salvar = async () => {
    if (salvando || !goal || c.value <= 0) return
    setSalvando(true)
    try {
      const { error } = await supabase.from('goal_moves').insert({ goal_id: goal.id, amount: tirar ? -c.value : c.value, month })
      if (error) { setSalvando(false); return s.toast(say(error), 'erro') }
      s.toast(tirar ? `Tirou ${money(c.value)} de ${goal.name}` : `Guardou ${money(c.value)} em ${goal.name}`)
      await s.reload(); onClose()
    } catch {
      setSalvando(false)
      s.toast('Erro ao movimentar caixinha', 'erro')
    }
  }
  const trocarDono = async (owner: string | null) => {
    if (!goal || salvando) return
    const { error } = await supabase.from('goals').update({ owner }).eq('id', goal.id)
    if (error) return s.toast(say(error), 'erro')
    await s.reload(); onClose()
  }
  const encerrar = async () => {
    if (!goal || salvando) return
    setSalvando(true)
    try {
      await supabase.from('goals').update({ archived: true }).eq('id', goal.id)
      await s.reload(); onClose()
    } catch {
      setSalvando(false)
    }
  }
  return (
    <Sheet open={!!goal} onClose={salvando ? () => {} : onClose} title={goal ? `${goal.emoji} ${goal.name}` : ''}>
      <div className="segmento">
        <button aria-pressed={!tirar} onClick={() => !salvando && setTirar(false)}>Guardar</button>
        <button aria-pressed={tirar} onClick={() => !salvando && setTirar(true)}>Tirar</button>
      </div>
      <div className={`visor ${tirar ? 'sai' : 'entra'} cabe`}><Cartaz value={c.value} size="g" /></div>
      <Teclado onKey={salvando ? () => {} : c.press} />
      <p className="pequeno leve">Conta no mês de {monthName(month)}{tirar ? ' e volta para a sobra.' : ' e sai da sobra.'}</p>
      <button className={`btn cheio ${tirar ? 'tomate' : 'folha'}`} onClick={salvar} disabled={c.value <= 0 || salvando}>
        {salvando ? 'Salvando…' : tirar ? 'Tirar da caixinha' : 'Guardar na caixinha'}
      </button>
      {historico.length > 0 && (
        <div className="folha-lista" style={{ marginTop: 18, boxShadow: 'none', border: '1px solid var(--linha)' }}>
          {historico.map(m => (
            <div className="linha" key={m.id} style={{ minHeight: 48 }}>
              <div className="meio"><div className="nome">{+m.amount > 0 ? 'Guardou' : 'Tirou'} · {s.memberName(m.member_id)}</div><div className="info">{monthName(m.month)}</div></div>
              <span className={`valor ${+m.amount > 0 ? 'entra' : 'sai'}`}>{money(Math.abs(+m.amount))}</span>
            </div>
          ))}
        </div>
      )}
      <DeQuem value={goal?.owner ?? null} onChange={trocarDono} />
      <button className="btn fantasma cheio" style={{ marginTop: 14 }} onClick={encerrar} disabled={salvando}>Encerrar caixinha</button>
    </Sheet>
  )
}

function NovaCaixinha({ open, dono, onClose }: { open: boolean; dono: string; onClose: () => void }) {
  const s = useStore()
  const c = useCents(0)
  const [salvando, setSalvando] = useState(false)
  const [f, setF] = useState({ name: '', emoji: '✈️', deadline: '', color: 'abobora' })
  const [owner, setOwner] = useState<string | null>(dono)
  const [aberta, setAberta] = useState(false)
  if (open !== aberta) { setAberta(open); if (open) setOwner(dono) }
  const salvar = async () => {
    if (salvando) return
    if (!f.name.trim() || c.value <= 0) return s.toast('Dê um nome e um valor de meta', 'erro')
    setSalvando(true)
    try {
      const { error } = await supabase.from('goals').insert({ name: f.name.trim(), emoji: f.emoji, target: c.value, deadline: f.deadline || null, color: f.color, owner })
      if (error) { setSalvando(false); return s.toast(say(error), 'erro') }
      setF({ name: '', emoji: '✈️', deadline: '', color: 'abobora' }); c.set(0)
      await s.reload(); onClose()
    } catch {
      setSalvando(false)
      s.toast('Erro ao criar caixinha', 'erro')
    }
  }
  return (
    <Sheet open={open} onClose={salvando ? () => {} : onClose} title="Nova caixinha">
      <label className="campo"><span>Para quê</span><input className="entrada" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Viagem, reserva, carro…" disabled={salvando} /></label>
      <DeQuem value={owner} onChange={o => !salvando && setOwner(o)} />
      <div className="chips" style={{ marginTop: 10 }}>{['✈️', '🛟', '🚗', '🏠', '💍', '👶', '🎓', '🎄', '🫙'].map(e => <button key={e} className="chip" aria-pressed={f.emoji === e} onClick={() => !salvando && setF({ ...f, emoji: e })} style={{ fontSize: 20 }}>{e}</button>)}</div>
      <div className="campo"><span>Meta</span></div>
      <div className="visor entra" style={{ minHeight: 70, paddingTop: 0 }}><Cartaz value={c.value} size="g" /></div>
      <Teclado onKey={salvando ? () => {} : c.press} />
      <label className="campo"><span>Até quando (opcional)</span><input className="entrada" type="date" value={f.deadline} onChange={e => setF({ ...f, deadline: e.target.value })} disabled={salvando} /></label>
      <div className="campo"><span>Cor do pote</span>
        <div className="chips">{GOAL_COLORS.map(cor => <button key={cor} aria-label={cor} aria-pressed={f.color === cor} onClick={() => !salvando && setF({ ...f, color: cor })}
          style={{ width: 40, height: 40, borderRadius: 0, background: COR_POTE[cor], outline: f.color === cor ? '3px solid var(--tinta)' : 'none', outlineOffset: 2 }} />)}</div>
      </div>
      <button className="btn folha cheio" style={{ marginTop: 20 }} onClick={salvar} disabled={salvando}>
        {salvando ? 'Criando…' : 'Criar caixinha'}
      </button>
    </Sheet>
  )
}
