import { formatWhen } from '../engine/date-parser.js';
import type { ItemWithAssignments } from './view-queries.js';

interface Props {
  item: ItemWithAssignments;
  onEdit?: (item: ItemWithAssignments) => void;
  onToggleDone?: (id: number, done: boolean) => void;
  onTrash?: (id: number) => void;
}

export function ItemRow({ item, onEdit, onToggleDone, onTrash }: Props) {
  const done = item.done_date !== null;
  return (
    <li
      className={`item-row ${done ? 'done' : ''} ${onEdit ? 'clickable' : ''}`}
      onClick={() => onEdit?.(item)}
    >
      <button
        className={`item-check ${done ? 'checked' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleDone?.(item.id, !done);
        }}
        aria-label={done ? 'Mark not done' : 'Mark done'}
        title={done ? 'Mark not done' : 'Mark done'}
      >
        {done ? '✓' : ''}
      </button>
      <span className="item-text">{item.text}</span>
      {item.when_date !== null && (
        <span
          className={`item-when ${
            item.when_date < Math.floor(Date.now() / 1000) && !done
              ? 'item-when-overdue'
              : ''
          }`}
          title={new Date(item.when_date * 1000).toString()}
        >
          {formatWhen(item.when_date)}
        </span>
      )}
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
      {onTrash && (
        <button
          className="item-trash"
          onClick={(e) => {
            e.stopPropagation();
            onTrash(item.id);
          }}
          aria-label="Delete item"
        >
          ×
        </button>
      )}
    </li>
  );
}
