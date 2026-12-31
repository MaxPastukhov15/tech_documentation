import type { CatalogData, TreeNode } from '../../parser/types';
import { viewHref } from '../router';

function Node({ node, doc, pdfPage = node.pdfPage }: { node: TreeNode; doc: string; pdfPage?: number }) {
  return (
    <li>
      <a class="row" href={viewHref(doc, pdfPage)}>{node.label}</a>
      {node.children.length > 0 && <ul>{node.children.map(c => <Node key={c.label} node={c} doc={doc} />)}</ul>}
    </li>
  );
}

export function AllTree({ catalog }: { catalog: CatalogData }) {
  return (
    <div class="screen">
      <h1>Весь каталог</h1>
      <ul class="tree">
        {/* tree[i] belongs to documents[i]; the document title opens it from the first page */}
        {catalog.tree.map((n, i) => (
          <Node key={catalog.documents[i].id} node={n} doc={catalog.documents[i].id} pdfPage={1} />
        ))}
      </ul>
    </div>
  );
}
