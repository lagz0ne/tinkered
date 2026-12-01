import type {
  AccessorDeclaration,
  ArrowFunction,
  FunctionDeclaration,
  FunctionExpression,
  MethodDeclaration,
  Node,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isMethodDeclaration,
  isSetAccessorDeclaration,
} from "typescript-api/ast/is";

/** A function with a body of its own: a declaration, an expression, an arrow, a method, an accessor. */
export type Fn =
  | FunctionDeclaration
  | FunctionExpression
  | ArrowFunction
  | MethodDeclaration
  | AccessorDeclaration;

export function isFn(node: Node): node is Fn {
  return (
    isFunctionDeclaration(node) ||
    isFunctionExpression(node) ||
    isArrowFunction(node) ||
    isMethodDeclaration(node) ||
    isGetAccessorDeclaration(node) ||
    isSetAccessorDeclaration(node)
  );
}

export function walk(node: Node, visit: (node: Node) => void) {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

/** Walk a body without entering the functions inside it. */
export function ownWalk(node: Node, visit: (node: Node) => void) {
  visit(node);
  node.forEachChild((child) => {
    if (!isFn(child)) ownWalk(child, visit);
  });
}

/** The nearest function around a node. */
export function enclosingFn(node: Node): Fn | undefined {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFn(parent)) return parent;
  }
}

/** The outermost function around a node. */
export function outermostFn(node: Node) {
  let root: Fn | undefined;
  for (let owner = enclosingFn(node); owner; owner = enclosingFn(owner)) root = owner;
  return root;
}
