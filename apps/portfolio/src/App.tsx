import './App.scss';
import { asyncHelpers } from '@sedaia/asyncHelpers';

import { Component, createSignal } from 'solid-js';
import Counter from './Counter';

const App: Component = () => {
  const [counter, setCounter] = createSignal(0);
  setInterval(setCounter, 1000, (c: number) => c + 1);

  return (
    <>
      <div>
        <h1 class="header">{counter()}</h1>
      </div>
      <Counter />
      <p>{asyncHelpers()}</p>
    </>
  );
};

export default App;
