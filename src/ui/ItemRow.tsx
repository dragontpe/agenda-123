import type { ItemWithAssignments } from './view-queries.js';

interface Props {
  item: ItemWithAssignments;
  onTrash?: (id: number) => void;
}

export function ItemRow({ item, onTrash }: Props) {
  const done = item.done_date !== null;
  return (
    <li className={`item-row ${done ? 'done' : ''}`}>
      <span className="item-marker" aria-hidden="true">
        {done ? '!!' : '·'}
      </span>
      <span className="item-text">{item.text}</span>
      <span className="item-tags">
        {item.assignments.map((a) => (
          <span
            key={a.category_id}
            className={`tag ${a.explicit ? 'tag-explicit' : 'tag-conditional'}`}
            title={a.explicit ? 'explicit' : 'conditional (via condition)'}
          >
            {a.category_name}
            {a.explicit ? '' : <sup>c</sup>}
          </span>
        ))}
      </span>
      {onTrash && !done && (
        <button
          className="item-trash"
          onClick={() => onTrash(item.id)}
          aria-label="Delete item"
        >
          ×
        </button>
      )}
    </li>
  );
}
