import type { CatalogData, TreeNode } from '../../parser/types';
import { viewCatalogHref } from '../router';

function Node({ node }: { node: TreeNode }) {
  return (
    <li>
      <a class="row" href={viewCatalogHref(node.pdfPage)}>{node.label}</a>
      {node.children.length > 0 && <ul>{node.children.map(c => <Node key={c.label} node={c} />)}</ul>}
    </li>
  );
}

export function AllTree({ catalog }: { catalog: CatalogData }) {
  return (
    <div class="screen">
      <h1>Весь каталог</h1>
      <a class="row" href={viewCatalogHref(1)}>Открыть с первой страницы</a>
      <ul class="tree">{catalog.tree.map(n => <Node key={n.label} node={n} />)}</ul>
    </div>
  );
}
