declare module "react" {
  export type ReactNode =
    | string
    | number
    | boolean
    | null
    | undefined
    | ReactElement
    | Iterable<ReactNode>;

  export interface ReactElement<P = any> {
    type: any;
    props: P;
    key: string | number | null;
  }

  export type Key = string | number;

  export interface RefObject<T> {
    readonly current: T | null;
  }

  export interface MutableRefObject<T> {
    current: T;
  }

  export type SetStateAction<S> = S | ((prevState: S) => S);
  export type Dispatch<A> = (value: A) => void;
  export type DependencyList = readonly unknown[];
  export type EffectCallback = () => void | (() => void);

  export type ChangeEvent<T = HTMLElement> = {
    target: T & { value: string; checked: boolean };
    currentTarget: T;
    preventDefault: () => void;
    stopPropagation: () => void;
  };

  export type ComponentType<P = {}> = (props: P) => ReactElement | null;

  export class Component<P = {}, S = {}> {
    props: Readonly<P>;
    state: Readonly<S>;
    constructor(props: P);
    setState(state: Partial<S> | ((prevState: Readonly<S>) => Partial<S> | null)): void;
    render(): ReactNode;
  }

  export function memo<P>(component: ComponentType<P>): ComponentType<P>;

  export function useState<S>(
    initialState: S | (() => S),
  ): [S, Dispatch<SetStateAction<S>>];
  export function useState<S = undefined>(): [
    S | undefined,
    Dispatch<SetStateAction<S | undefined>>,
  ];
  export function useEffect(effect: EffectCallback, deps?: DependencyList): void;
  export function useCallback<T extends (...args: any[]) => any>(
    callback: T,
    deps: DependencyList,
  ): T;
  export function useMemo<T>(factory: () => T, deps: DependencyList): T;
  export function useRef<T>(initialValue: T): MutableRefObject<T>;
  export function useRef<T>(initialValue: T | null): RefObject<T>;

  export function StrictMode(props: { children?: ReactNode }): ReactElement;

  export namespace JSX {
    interface ElementAttrs {
      [prop: string]: any;
      onChange?: (event: ChangeEvent<any>) => void;
      onClick?: (event: any) => void;
    }
    interface IntrinsicElements {
      input: ElementAttrs;
      select: ElementAttrs;
      textarea: ElementAttrs;
      [elemName: string]: ElementAttrs;
    }
    interface Element extends ReactElement {}
    interface IntrinsicAttributes {
      key?: Key | null;
    }
  }
}

declare module "react/jsx-runtime" {
  import type { JSX as ReactJSX, ReactElement } from "react";
  export const Fragment: unique symbol;
  export function jsx(type: any, props: any, key?: string | number): ReactElement;
  export function jsxs(type: any, props: any, key?: string | number): ReactElement;
  export namespace JSX {
    type IntrinsicElements = ReactJSX.IntrinsicElements;
    type Element = ReactJSX.Element;
    type IntrinsicAttributes = ReactJSX.IntrinsicAttributes;
  }
}

declare module "react-dom/client" {
  import type { ReactNode } from "react";
  export interface Root {
    render(children: ReactNode): void;
    unmount(): void;
  }
  export function createRoot(container: Element | DocumentFragment): Root;
}
