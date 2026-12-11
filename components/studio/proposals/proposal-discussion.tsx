"use client";
import { useRef, useState } from "react";
import { MessageSquare, Send } from "lucide-react";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { errorText, whenText, type ProposalComment } from "./types";

export function ProposalDiscussion({ comments, currentVersion, viewingVersion, canComment, disabled, onPost, onCurrentVersion }: {
  comments: ProposalComment[]; currentVersion: number; viewingVersion: number; canComment: boolean; disabled: boolean;
  onPost: (payload: { version: number; body: string; request_id: string }) => Promise<unknown>; onCurrentVersion: () => void;
}) {
  const [body, setBody] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const lock = useRef(false);
  const pending = useRef<{ version: number; body: string; request_id: string } | null>(null);
  const isCurrent = viewingVersion === currentVersion;
  async function post(event: React.FormEvent) {
    event.preventDefault(); if (lock.current || disabled || !canComment || !isCurrent || !body.trim()) return;
    const text = body.trim();
    if (!pending.current || pending.current.body !== text || pending.current.version !== currentVersion) pending.current = { version: currentVersion, body: text, request_id: crypto.randomUUID() };
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try { await onPost(pending.current); pending.current = null; setBody(""); setNotice("Comment posted."); }
    catch (cause) { setError(errorText(cause)); }
    finally { lock.current = false; setBusy(false); }
  }
  const ordered = [...comments].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  return <section className="proposal-discussion" aria-label="Proposal discussion">
    <header><div><MessageSquare size={18} aria-hidden="true" /><h3>Discussion</h3></div><span>{comments.length} {comments.length === 1 ? "comment" : "comments"}</span></header>
    {ordered.length ? <ol className="proposal-comments">{ordered.map(comment => <li key={comment.id}>
      <span className="proposal-comment-avatar" aria-hidden="true">{(comment.author_name || comment.author_email || "?").slice(0, 1).toUpperCase()}</span>
      <article><div className="proposal-comment-meta"><strong>{comment.author_name || comment.author_email || "Team member"}</strong><span>v{comment.version}</span>{comment.kind !== "comment" && <span className={`proposal-comment-kind ${comment.kind}`}>{comment.kind === "approval" ? "Approved" : "Changes requested"}</span>}<time dateTime={comment.created_at}>{whenText(comment.created_at)}</time></div><p>{comment.body}</p></article>
    </li>)}</ol> : <p className="proposal-discussion-empty">No comments yet. Share feedback and keep the review conversation here.</p>}
    {canComment ? isCurrent ? <form className="proposal-comment-form" onSubmit={post} noValidate>
      <label htmlFor="proposal-comment">Comment <span>on version {currentVersion}</span></label><Textarea id="proposal-comment" value={body} rows={3} maxLength={2000} disabled={disabled || busy} placeholder="Add feedback, a question or an update for the reviewers." onChange={event => { setBody(event.target.value); setError(""); setNotice(""); }} aria-describedby="proposal-comment-help" />
      {error && <p className="proposal-inline-error" role="alert">{error}</p>}
      <div className="proposal-comment-footer"><p id="proposal-comment-help">{body.length} / 2,000 characters</p><Button type="submit" disabled={!body.trim() || disabled || busy}><Send size={15} />{busy ? "Posting…" : "Post comment"}</Button></div>
    </form> : <div className="proposal-comment-version"><p>Switch to the current version to comment.</p><Button variant="outline" size="sm" onClick={onCurrentVersion}>View version {currentVersion}</Button></div> : <p className="proposal-comment-readonly">This discussion is read-only for your account.</p>}
    {notice && <p className="proposal-comment-notice" role="status">{notice}</p>}
  </section>;
}
