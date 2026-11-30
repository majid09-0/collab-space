import { useEffect, useRef, useState } from 'react';

export default function Chat({ messages, me, typing, aiBusy, onSend, onTyping }) {
  const [text, setText] = useState('');
  const box = useRef(null);
  const lastTyping = useRef(0);

  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages, aiBusy]);

  const send = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
  };
  const change = (e) => {
    setText(e.target.value);
    if (Date.now() - lastTyping.current > 1500) { lastTyping.current = Date.now(); onTyping(); }
  };

  return (
    <div className="chat-panel">
      <div className="log" ref={box}>
        {messages.length === 0 && <p className="muted">No messages yet. Start with @ai to ask the AI teammate.</p>}
        {messages.map((m) => (
          <div key={m._id} className={'msg' + (m.isAi ? ' ai' : '')}>
            <b>{m.name === me ? 'You' : m.name}</b>
            <span>{m.text}</span>
          </div>
        ))}
        {aiBusy && <div className="msg ai"><b>AI teammate</b><span className="muted">is thinking...</span></div>}
      </div>
      <div className="typing">{typing ? `${typing} is typing...` : ''}</div>
      <form className="row" onSubmit={send}>
        <input placeholder="Message, or @ai to ask the AI" value={text} onChange={change} />
        <button className="primary">Send</button>
      </form>
    </div>
  );
}
