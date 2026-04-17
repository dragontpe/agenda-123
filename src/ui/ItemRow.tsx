import type { ItemWithAssignments } from './view-queries.js';

interface Props {
  item: ItemWithAssignments;
  onEdit?: (item: ItemWithAssignments) => void;
  onTrash?: (id: number) => void;
}

export function ItemRow({ item, onEdit, onTrash }: Props) {
  const done = item.done_date !== null;
  return (
    <li
      className={`item-row ${done ? 'done' : ''} ${onEdit ? 'clickable' : ''}`}
      onClick={() => onEdit?.(item)}
    >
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
