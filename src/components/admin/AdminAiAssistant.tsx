import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useApp } from '../../context/AppContext.tsx';
import { authFetch } from '../../lib/api.ts';
import {
  Sparkles, Send, Bot, User, Paperclip, Loader2, CheckCircle2,
  Calendar, Newspaper, Award, Activity, Image as ImageIcon, X, Check, Ban
} from 'lucide-react';

interface ChatMsg {
  role: 'user' | 'model';
  text: string;
  imageUrl?: string;
  executedActions?: any[];
}
interface PendingAction {
  id: string;
  type: string;
  args: Record<string, unknown>;
  expiresAt: string;
}

export const AdminAiAssistant: React.FC = () => {
  const { currentUser, addToast, setAdminTab } = useApp();
  const [messages, setMessages] = useState<ChatMsg[]>([{
    role: 'model',
    text: `Assalam-o-Alaikum, ${currentUser?.name || 'Admin'}! I am your NexGen Council Admin AI Assistant. I can help with events, news, programs, team profiles, selected website settings, activity logs, and technical guidance. Any change will be shown for your confirmation before it is applied.`
  }]);
  const [inputText, setInputText] = useState('');
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading, pendingAction]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      addToast('Please select a supported image up to 5 MB.', 'error');
      e.target.value = '';
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read this image.'));
        reader.readAsDataURL(file);
      });
      const res = await authFetch('/api/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, filename: file.name, entityType: 'event', entityTitle: file.name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setPendingImageUrl(data.url);
      addToast('Image uploaded and attached.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSend = async (textToSend?: string) => {
    const promptText = (textToSend !== undefined ? textToSend : inputText).trim();
    if ((!promptText && !pendingImageUrl) || loading || pendingAction) return;
    const userMsg: ChatMsg = { role: 'user', text: promptText, imageUrl: pendingImageUrl || undefined };
    const history = messages.slice(-8).map(m => ({ role: m.role, text: m.text }));
    setMessages(prev => [...prev, userMsg]);
    if (textToSend === undefined) setInputText('');
    const currentImage = pendingImageUrl;
    setPendingImageUrl(null);
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: promptText, imageUrl: currentImage, history })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Admin AI request failed');
      setMessages(prev => [...prev, { role: 'model', text: data.reply || 'I have prepared a response.' }]);
      setPendingAction(data.pendingAction || null);
    } catch (err: any) {
      addToast(err?.message || 'Admin AI request failed.', 'error');
      setMessages(prev => [...prev, { role: 'model', text: err?.message || 'I could not complete that request. Please try again.' }]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!pendingAction || loading) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/ai/confirm', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationId: pendingAction.id })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action could not be confirmed');
      setMessages(prev => [...prev, {
        role: 'model', text: `Confirmed and completed: ${data.executedAction?.title || data.executedAction?.type || 'Admin action'}.`,
        executedActions: data.executedAction ? [data.executedAction] : []
      }]);
      setPendingAction(null);
      addToast('Admin AI action completed successfully.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Confirmation failed.', 'error');
      setMessages(prev => [...prev, { role: 'model', text: err?.message || 'Confirmation failed. Please prepare the action again.' }]);
      setPendingAction(null);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setPendingAction(null);
    setMessages(prev => [...prev, { role: 'model', text: 'Action cancelled. No website changes were made.' }]);
  };

  const suggestions = [
    { label: 'Prepare a workshop event', prompt: 'Prepare a draft workshop event. Ask me for any missing date, time, location, or description.' },
    { label: 'Draft a news announcement', prompt: 'Prepare a professional draft news announcement for NexGen Council. Ask for missing facts rather than inventing them.' },
    { label: 'Check recent activity logs', prompt: 'Summarize the last 15 admin activity logs.' },
    { label: 'Explain admin 2FA', prompt: 'Explain how an admin can configure Google Authenticator 2FA in the existing admin panel.' }
  ];

  const actionLabel = (type: string) => ({
    create_event: 'Create event', create_news: 'Create news article', create_program: 'Create program',
    create_team_member: 'Add team member', update_settings: 'Update website settings'
  } as Record<string, string>)[type] || type;

  return (
    <div className="space-y-4 max-w-5xl mx-auto w-full pb-6">
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-blue-950 text-white rounded-2xl p-6 shadow-xl border border-indigo-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shrink-0"><Sparkles className="w-6 h-6" /></div>
          <div>
            <h1 className="text-xl font-serif font-bold tracking-tight">Admin AI Assistant</h1>
            <p className="text-xs text-indigo-200 mt-0.5">Gemini-powered assistance with verified admin access and confirmation before changes.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setAdminTab('events')} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" />View Events</button>
          <button type="button" onClick={() => setAdminTab('news')} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5"><Newspaper className="w-3.5 h-3.5" />View News</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {suggestions.map(chip => <button key={chip.label} type="button" disabled={loading || Boolean(pendingAction)} onClick={() => handleSend(chip.prompt)} className="text-xs font-medium bg-white hover:bg-indigo-50 border border-slate-200 text-slate-700 px-3.5 py-2 rounded-xl shadow-xs disabled:opacity-50"><Sparkles className="w-3 h-3 text-indigo-600 inline mr-1.5" />{chip.label}</button>)}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[560px] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {messages.map((msg, idx) => <div key={idx} className={`flex items-start gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
            <div className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${msg.role === 'user' ? 'bg-slate-900 text-white' : 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white'}`}>{msg.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}</div>
            <div className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-2 ${msg.role === 'user' ? 'bg-slate-900 text-white rounded-tr-none' : 'bg-slate-100 text-slate-900 rounded-tl-none border border-slate-200/80'}`}>
              {msg.imageUrl && <img src={msg.imageUrl} alt="Admin attachment" className="max-h-48 rounded-xl object-cover border border-slate-300" />}
              {msg.role === 'user' ? (
                <div className="whitespace-pre-wrap break-words">{msg.text}</div>
              ) : (
                <div className="min-w-0 break-words space-y-2 [&_h1]:text-lg [&_h1]:font-bold [&_h1]:mt-3 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:mt-2 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_strong]:font-bold [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-300 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600 [&_a]:text-blue-700 [&_a]:underline [&_table]:w-full [&_table]:text-xs [&_th]:border [&_th]:border-slate-300 [&_th]:p-2 [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-slate-900 [&_pre]:p-3 [&_pre]:text-slate-100 [&_code]:rounded [&_code]:bg-slate-200 [&_code]:px-1">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {msg.text}
                  </ReactMarkdown>
                </div>
              )}
              {msg.executedActions?.length ? <div className="mt-2 pt-2 border-t border-slate-200 text-emerald-700 font-semibold"><CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />Action completed and logged.</div> : null}
            </div>
          </div>)}
          {loading && <div className="flex items-center gap-3 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin text-indigo-600" />Admin AI is processing your request...</div>}
          {pendingAction && <div className="ml-0 sm:ml-12 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-sm"><Activity className="w-4 h-4" />Review action before applying</div>
            <p className="text-sm font-semibold text-slate-900">{actionLabel(pendingAction.type)}</p>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-white border border-amber-200 p-3 text-[11px] text-slate-700">{JSON.stringify(pendingAction.args, null, 2)}</pre>
            <p className="text-[11px] text-amber-900">This request expires in five minutes. No changes have been made yet.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={loading} onClick={handleConfirm} className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"><Check className="w-3.5 h-3.5 inline mr-1" />Confirm and apply</button>
              <button type="button" disabled={loading} onClick={handleCancel} className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold disabled:opacity-50"><Ban className="w-3.5 h-3.5 inline mr-1" />Cancel</button>
            </div>
          </div>}
          <div ref={messagesEndRef} />
        </div>

        {pendingImageUrl && <div className="px-4 py-2 bg-indigo-50 border-t border-indigo-100 flex items-center justify-between gap-3"><span className="text-xs text-indigo-950 truncate"><ImageIcon className="w-4 h-4 inline mr-2" />Image attached: {pendingImageUrl}</span><button type="button" onClick={() => setPendingImageUrl(null)} aria-label="Remove image" className="p-1 text-indigo-700"><X className="w-4 h-4" /></button></div>}
        <div className="p-3 sm:p-4 border-t border-slate-200 bg-white">
          <div className="flex items-center gap-2">
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" />
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploadingImage || loading || Boolean(pendingAction)} title="Upload image" className="p-2.5 rounded-xl border border-slate-300 text-slate-700 disabled:opacity-50">{uploadingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}</button>
            <input type="text" value={inputText} onChange={e => setInputText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }} placeholder="Ask AI to prepare content, check logs, or explain settings..." disabled={loading || Boolean(pendingAction)} className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-900 disabled:bg-slate-100" />
            <button type="button" onClick={() => handleSend()} disabled={loading || Boolean(pendingAction) || (!inputText.trim() && !pendingImageUrl)} className="px-5 py-2.5 bg-indigo-950 hover:bg-indigo-900 text-white rounded-xl text-xs sm:text-sm font-bold disabled:opacity-50 inline-flex items-center gap-1.5"><Send className="w-4 h-4" /><span className="hidden sm:inline">Send</span></button>
          </div>
        </div>
      </div>
    </div>
  );
};
