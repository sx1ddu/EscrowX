import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Send,
  MessageSquare,
  ArrowLeft,
  ShieldCheck,
  Package,
  ExternalLink,
} from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { getActiveSocket } from '../../realtime/socketClient.js';
import Loader from '../../components/common/Loader.jsx';

const ChatPage = () => {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.session);

  const [chats, setChats] = useState([]);
  const [messages, setMessages] = useState([]);
  const [nextBefore, setNextBefore] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [active, setActive] = useState(chatId || null);
  const [input, setInput] = useState('');
  const [loadingChats, setLoadingChats] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [mobileShowChat, setMobileShowChat] = useState(!!chatId);

  const messagesEndRef = useRef(null);

  // Fetch all chats for authenticated user
  useEffect(() => {
    api
      .get('/chats')
      .then(({ data }) => {
        const chatList = data.data?.chats || [];
        setChats(chatList);
        if (!active && chatList.length > 0 && !chatId) {
          // don't auto select on mobile
          if (window.innerWidth >= 768) {
            setActive(chatList[0]._id);
          }
        }
      })
      .catch((err) => console.error('Failed to load chats:', err))
      .finally(() => setLoadingChats(false));
  }, [active, chatId]);

  // Sync active when chatId changes in URL
  useEffect(() => {
    if (chatId) {
      setActive(chatId);
      setMobileShowChat(true);
    }
  }, [chatId]);

  // Fetch messages and attach socket listeners for active chat
  useEffect(() => {
    if (!active) return;
    setLoadingMessages(true);

    api
      .get(ENDPOINTS.CHATS.MESSAGES(active), { params: { limit: 30 } })
      .then(({ data }) => {
        const list = [...(data.data?.messages || [])].reverse();
        setMessages(list);
        setNextBefore(data.data?.nextCursor || null);
      })
      .catch((err) => console.error('Failed to load messages:', err))
      .finally(() => setLoadingMessages(false));

    const socket = getActiveSocket();
    if (socket) {
      socket.emit('JOIN_CHAT', active);

      const handleIncomingMessage = ({ chatId: incomingChatId, message }) => {
        if (incomingChatId === active) {
          setMessages((prev) => {
            if (message._id && prev.some((m) => m._id === message._id)) return prev;
            return [...prev, message];
          });
        }
      };

      socket.on('NEW_MESSAGE', handleIncomingMessage);

      return () => {
        socket.emit('LEAVE_CHAT', active);
        socket.off('NEW_MESSAGE', handleIncomingMessage);
      };
    }
  }, [active]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const selectConversation = (id) => {
    setActive(id);
    setMobileShowChat(true);
    navigate(`/chat/${id}`, { replace: true });
  };

  const handleBackToList = () => {
    setMobileShowChat(false);
    navigate('/chat', { replace: true });
  };

  const sendMessage = async (e) => {
    e?.preventDefault();
    if (!input.trim() || !active) return;

    const currentInput = input.trim();
    const optimisticMsg = {
      content: currentInput,
      sender: { _id: user._id, name: user.name },
      type: 'text',
      createdAt: new Date().toISOString(),
    };

    setMessages((m) => [...m, optimisticMsg]);
    setInput('');

    try {
      const { data } = await api.post(`/chats/${active}/messages`, { content: currentInput });
      if (data.data?.message) {
        setMessages((prev) => {
          const filtered = prev.filter((m) => m !== optimisticMsg);
          return [...filtered, data.data.message];
        });
      }
    } catch (err) {
      console.error('Failed to send message:', err);
    }
  };

  const activeChat = chats.find((c) => c._id === active);
  const otherParticipant = activeChat?.participants?.find((p) => p._id !== user?._id);

  return (
    <div className="max-w-6xl mx-auto space-y-4">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-trust-600" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              Secure Communications
            </span>
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Encrypted Transaction Messages
          </h1>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 font-mono">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Audit-Protected Channel</span>
        </div>
      </div>

      {/* Main Split Window */}
      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-ledger-sm flex h-[620px]">

        {/* ── Left Pane: Conversation List (320px on desktop) ── */}
        <div
          className={`w-full md:w-80 border-r border-slate-200 flex flex-col ${
            mobileShowChat ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Conversations
            </span>
            <span className="text-[10px] font-mono text-slate-400">{chats.length} active</span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
            {loadingChats ? (
              <Loader text="Loading conversations..." />
            ) : chats.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                No message threads found. Start an inquiry on any product detail page.
              </div>
            ) : (
              chats.map((chat) => {
                const other = chat.participants?.find((p) => p._id !== user?._id);
                const isCurrent = active === chat._id;

                return (
                  <button
                    key={chat._id}
                    type="button"
                    onClick={() => selectConversation(chat._id)}
                    className={`w-full p-4 text-left transition flex items-start gap-3 hover:bg-slate-50 ${
                      isCurrent ? 'bg-slate-50 border-l-3 border-slate-900 font-semibold' : ''
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center text-xs flex-shrink-0">
                      {other?.name?.[0]?.toUpperCase() || 'U'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {other?.name || 'Counterparty'}
                        </p>
                        <span className="text-[10px] font-mono text-slate-400">
                          {chat.lastMessage?.createdAt
                            ? new Date(chat.lastMessage.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : ''}
                        </span>
                      </div>

                      {chat.product?.title && (
                        <p className="text-[11px] text-trust-700 truncate font-medium">
                          Item: {chat.product.title}
                        </p>
                      )}

                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {chat.lastMessage?.content || 'Conversation initialized.'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* ── Right Pane: Active Chat Room ── */}
        <div
          className={`flex-1 flex flex-col bg-slate-50/30 ${
            !mobileShowChat ? 'hidden md:flex' : 'flex'
          }`}
        >
          {!active ? (
            <div className="flex-1 flex items-center justify-center p-8 text-center text-slate-400">
              <div>
                <MessageSquare className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                <h3 className="text-sm font-bold text-slate-700">Select a Conversation</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-xs">
                  Choose a negotiation thread from the left to view messages and coordinate order details.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Chat Room Header */}
              <div className="p-3.5 sm:px-6 border-b border-slate-200 bg-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleBackToList}
                    className="md:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <div className="w-9 h-9 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center text-xs">
                    {otherParticipant?.name?.[0]?.toUpperCase() || 'U'}
                  </div>

                  <div>
                    <h3 className="text-xs font-bold text-slate-900 leading-tight">
                      {otherParticipant?.name || 'Counterparty'}
                    </h3>
                    <span className="text-[10px] font-mono text-emerald-600 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Active Ledger Channel
                    </span>
                  </div>
                </div>

                {activeChat?.product && (
                  <Link
                    to={`/products/${activeChat.product._id}`}
                    className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-trust-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg transition"
                  >
                    <Package className="w-3.5 h-3.5 text-slate-400" />
                    <span className="truncate max-w-[140px]">{activeChat.product.title}</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </Link>
                )}
              </div>

              {/* Security Advisory Pill */}
              <div className="bg-amber-50/70 border-b border-amber-200/80 px-4 py-1.5 text-[11px] text-amber-800 text-center font-mono">
                🛡️ Always conduct transactions via EscrowX. External bank or cash exchanges void buyer protection.
              </div>

              {/* Messages Container */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 custom-scrollbar">
                {nextBefore && (
                  <div className="text-center pb-2">
                    <button
                      type="button"
                      disabled={loadingOlder}
                      onClick={async () => {
                        setLoadingOlder(true);
                        try {
                          const { data } = await api.get(ENDPOINTS.CHATS.MESSAGES(active), {
                            params: { before: nextBefore, limit: 30 },
                          });
                          const older = [...(data.data?.messages || [])].reverse();
                          setMessages((prev) => [...older, ...prev]);
                          setNextBefore(data.data?.nextCursor || null);
                        } finally {
                          setLoadingOlder(false);
                        }
                      }}
                      className="px-3 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-mono text-slate-600 hover:bg-slate-50"
                    >
                      {loadingOlder ? 'Loading...' : 'Load older messages'}
                    </button>
                  </div>
                )}
                {loadingMessages ? (
                  <Loader text="Loading messages..." />
                ) : messages.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 text-xs">
                    No messages yet. Send an inquiry or confirm shipment details below.
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isMe = msg.sender?._id === user?._id || msg.sender === user?._id;

                    return (
                      <div
                        key={idx}
                        className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-xs sm:max-w-md px-4 py-2.5 rounded-2xl text-xs leading-relaxed shadow-2xs ${
                            isMe
                              ? 'bg-slate-900 text-white rounded-br-xs'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
                          }`}
                        >
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 mt-1 px-1">
                          {msg.createdAt
                            ? new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : ''}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Message Input Box */}
              <form onSubmit={sendMessage} className="p-3 sm:p-4 bg-white border-t border-slate-200 flex items-center gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Type an inquiry or trade detail..."
                  className="flex-1 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition"
                />
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="p-2.5 bg-slate-900 text-white rounded-xl hover:bg-trust-700 transition disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>

      </div>

    </div>
  );
};

export default ChatPage;
