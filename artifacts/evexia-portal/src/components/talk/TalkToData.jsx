import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, ArrowUpRight, History, MessagesSquare, Plus, Send, Trash2, X } from 'lucide-react';
import { talkToDataRequest } from '../../auth/adminSession.js';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { lookupFilters, lookupPeriod } from './talkFormat.js';
import './talkToData.css';

const PAGE = 25;

function Answer({ exchange, date, onOpenPath }) {
  const lookups = exchange.lookups || [];
  const used = lookups.filter((item) => item.status === 'ok');
  const links = [...new Map(used.flatMap((item) => item.links || []).map((link) => [link.path, link])).values()];
  if (exchange.status === 'pending') return <p className="talk-msg talk-msg--answer" role="status">Working on your question…</p>;
  if (exchange.status === 'failed') return <p className="talk-msg talk-msg--error" role="alert">{exchange.error}</p>;
  return (
    <div className="talk-msg talk-msg--answer" data-testid="talk-answer">
      <p>{exchange.answer}</p>
      {!exchange.hidden && (lookups.length ? (
        <ul className="talk-sources" aria-label="Data used">
          {lookups.map((item, index) => (
            <li key={index}>
              <strong>{item.label}</strong>
              {item.status === 'ok'
                ? <span>{lookupPeriod(item.period, date)} · {lookupFilters(item.filters)}</span>
                : <span>Not used: {item.message}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="talk-note">No system data was looked up for this reply.</p>)}
      {links.length > 0 && (
        <div className="talk-links">
          {links.map((link) => (
            <button key={link.path} type="button" onClick={() => onOpenPath(link.path)}>
              {link.label} <ArrowUpRight size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TalkToData({ user, onOpenPath }) {
  const { date } = useAdminDateFormatters();
  const confirm = usePlatformConfirm();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('chat');
  const [status, setStatus] = useState(null);
  const [chat, setChat] = useState(null);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState('');
  const [error, setError] = useState('');
  const [archived, setArchived] = useState(false);
  const [list, setList] = useState({ items: [], hasMore: false, loading: false });
  const launcherRef = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const chatId = useRef(null);
  const listRequest = useRef(0);
  const tab = useRef(false);
  chatId.current = chat?.id || null;
  tab.current = archived;

  const run = useCallback(async (work) => {
    setError('');
    try { await work(); }
    catch (failure) { if (failure?.name !== 'AbortError') setError(failure.message); }
  }, []);

  // Settings and permissions can change at any time, so reread on every open.
  useEffect(() => {
    if (!open) return;
    setStatus(null);
    void run(async () => {
      setStatus(await talkToDataRequest('/status'));
      const id = chatId.current;
      if (!id) return;
      try {
        const next = await talkToDataRequest(`/chats/${id}`);
        if (chatId.current === id) setChat(next);
      } catch (failure) {
        if (failure.status === 404) setChat(null);
        else throw failure;
      }
    });
  }, [open, run]);

  // Only the newest list request may publish; a save can finish after a tab switch.
  const load = useCallback(async (isArchived, offset = 0) => {
    const request = ++listRequest.current;
    setList((current) => ({ ...current, items: offset ? current.items : [], loading: true }));
    await run(async () => {
      const page = await talkToDataRequest('/chats', { params: { archived: isArchived, offset, limit: PAGE } });
      if (request !== listRequest.current) return;
      setList((current) => ({ items: offset ? [...current.items, ...page.items] : page.items, hasMore: page.hasMore, loading: false }));
    });
    if (request === listRequest.current) setList((current) => ({ ...current, loading: false }));
  }, [run]);

  useEffect(() => { if (open && view === 'history') void load(archived); }, [open, view, archived, load]);
  useEffect(() => { if (open) panelRef.current?.focus(); }, [open]);
  useEffect(() => { if (open && view === 'chat') endRef.current?.scrollIntoView({ block: 'end' }); }, [open, view, chat, asking]);

  const configured = status?.configured === true;
  const archivedChat = chat?.archived === true;

  function close() {
    setOpen(false);
    requestAnimationFrame(() => launcherRef.current?.focus());
  }

  function newChat() {
    setChat(null); setDraft(''); setError(''); setView('chat');
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function send(event) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || asking || !configured || archivedChat) return;
    setAsking(question); setDraft('');
    const from = chatId.current;
    await run(async () => {
      try {
        const next = await talkToDataRequest('/questions', { body: { question, chat_id: from } });
        // Do not pull the user back if they moved to another chat meanwhile.
        if (chatId.current === from) setChat(next);
      } catch (failure) {
        setDraft((current) => current || question);
        throw failure;
      }
    });
    setAsking('');
  }

  const openChat = (id) => run(async () => {
    setChat(await talkToDataRequest(`/chats/${id}`));
    setView('chat');
  });

  const setArchive = (item, value) => run(async () => {
    await talkToDataRequest(`/chats/${item.id}/archive`, { body: { archived: value } });
    if (chatId.current === item.id) setChat((current) => current && { ...current, archived: value });
    await load(tab.current);
  });

  async function remove(item) {
    const agreed = await confirm('This chat will be removed from your history. The Super Admin can still see it in the usage log.',
      { title: 'Delete this chat?', actionLabel: 'Delete chat' });
    if (!agreed) return;
    await run(async () => {
      await talkToDataRequest(`/chats/${item.id}/delete`, { body: {} });
      if (chatId.current === item.id) setChat(null);
      await load(tab.current);
    });
  }

  const openPath = (path) => { setOpen(false); onOpenPath(path); };

  return (
    <div className="talk">
      {!open && (
        <button ref={launcherRef} type="button" className="talk-launcher" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Talk to Data" title="Talk to Data" data-testid="button-talk-to-data">
          <MessagesSquare size={22} aria-hidden="true" />
        </button>
      )}
      {open && (
        <section ref={panelRef} tabIndex={-1} className="talk-panel" role="dialog" aria-label="Talk to Data" data-testid="panel-talk-to-data"
          onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
          <header className="talk-head">
            <h2>Talk to Data</h2>
            <button type="button" onClick={newChat} aria-label="New chat" title="New chat"><Plus size={17} aria-hidden="true" /></button>
            <button type="button" onClick={() => setView(view === 'history' ? 'chat' : 'history')} aria-label="Chat history" title="Chat history" aria-pressed={view === 'history'}><History size={17} aria-hidden="true" /></button>
            <button type="button" onClick={close} aria-label="Close Talk to Data" title="Close"><X size={18} aria-hidden="true" /></button>
          </header>
          <p className="talk-privacy">
            Usage is logged, deleted chats remain visible to the Super Admin, and questions are sent to an outside AI service. Do not type patient, doctor or contact details.
            {isSuperAdminIdentity(user) && <> <button type="button" onClick={() => openPath('/admin/talk-to-data-log')}>View usage log</button></>}
          </p>
          {error && <p className="talk-msg talk-msg--error talk-banner" role="alert">{error}</p>}
          {view === 'history' ? (
            <div className="talk-body">
              <div className="talk-tabs" role="group" aria-label="Chat list">
                <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>Chats</button>
                <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>Archived</button>
              </div>
              <ul className="talk-list">
                {list.items.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="talk-list__open" onClick={() => void openChat(item.id)}>
                      <span>{item.title}</span><small>{date(item.updatedAt.slice(0, 10))}</small>
                    </button>
                    <button type="button" onClick={() => void setArchive(item, !archived)} aria-label={`${archived ? 'Restore' : 'Archive'} chat: ${item.title}`} title={archived ? 'Restore' : 'Archive'}>
                      {archived ? <ArchiveRestore size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
                    </button>
                    <button type="button" onClick={() => void remove(item)} aria-label={`Delete chat: ${item.title}`} title="Delete"><Trash2 size={16} aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
              {list.loading && <p className="talk-note" role="status">Loading…</p>}
              {!list.loading && !list.items.length && <p className="talk-note">{archived ? 'No archived chats.' : 'No saved chats yet.'}</p>}
              {list.hasMore && !list.loading && <button type="button" className="talk-more" onClick={() => void load(archived, list.items.length)}>Show more</button>}
            </div>
          ) : (
            <div className="talk-body" aria-live="polite">
              {status && !status.configured && (
                <div className="talk-unavailable" role="status" data-testid="status-talk-unavailable">
                  <strong>{status.title}</strong>
                  <p>{status.message}</p>
                </div>
              )}
              {configured && !chat && !asking && <p className="talk-note">Ask about sales, orders, collections and dues, inventory and expiry, or MR performance.</p>}
              {chat?.exchanges.map((exchange) => (
                <div key={exchange.id} className="talk-turn">
                  <p className="talk-msg talk-msg--question">{exchange.question}</p>
                  <Answer exchange={exchange} date={date} onOpenPath={openPath} />
                </div>
              ))}
              {asking && (
                <div className="talk-turn">
                  <p className="talk-msg talk-msg--question">{asking}</p>
                  <p className="talk-msg talk-msg--answer" role="status">Working on your question…</p>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
          {view === 'chat' && (
            <form className="talk-form" onSubmit={send}>
              {archivedChat && <p className="talk-note">This chat is archived. <button type="button" onClick={() => void setArchive(chat, false)}>Restore it</button> to continue.</p>}
              <textarea ref={inputRef} rows={2} aria-label="Your question" placeholder={configured ? 'Type a question' : ''} value={draft} maxLength={status?.maxQuestionLength || 2000}
                disabled={!configured || archivedChat} onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) void send(event); }} data-testid="input-talk-question" />
              <button type="submit" aria-label="Send question" title="Send" disabled={!configured || archivedChat || Boolean(asking) || !draft.trim()}><Send size={17} aria-hidden="true" /></button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
