import { useState } from 'react';

const STATUS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];

export default function Tasks({ tasks, names, emit }) {
  const [text, setText] = useState('');
  const [assignee, setAssignee] = useState('');

  const add = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    emit('task:add', { text, assignee });
    setText('');
  };
  const owners = (
    <>
      <option value="">Anyone</option>
      {names.map((n) => <option key={n} value={n}>{n}</option>)}
    </>
  );

  return (
    <div className="tasks-panel">
      <form className="tform" onSubmit={add}>
        <input placeholder="Add a task" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>{owners}</select>
          <button className="primary">Add task</button>
        </div>
      </form>
      {tasks.length === 0 && <p className="muted">No tasks yet. Add one and give it an owner.</p>}
      {STATUS.map(([key, label]) => {
        const list = tasks.filter((t) => t.status === key);
        if (!list.length) return null;
        return (
          <div key={key} className="group">
            <h4>{label} ({list.length})</h4>
            <ul className="tasks">
              {list.map((t) => (
                <li key={t._id} className={t.status === 'done' ? 'done' : ''}>
                  <span className="ttext">{t.text}</span>
                  <div className="row small">
                    <select value={t.assignee || ''} onChange={(e) => emit('task:update', { id: t._id, assignee: e.target.value })}>{owners}</select>
                    <select value={t.status} onChange={(e) => emit('task:update', { id: t._id, status: e.target.value })}>
                      {STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <button className="link" onClick={() => emit('task:delete', t._id)}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
