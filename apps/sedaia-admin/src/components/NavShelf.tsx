import { For, useContext } from 'solid-js';
import { ToolHistoryContext } from '~/tool-history';

export default function NavShelf(props: { isOpen: boolean }) {
    const toolHistory = useContext(ToolHistoryContext);

    return (
        <nav
            id={'navigation-shelf'}
            data-expanded={props.isOpen}
            inert={!props.isOpen}
        >
            <aside class={'navigation-shelf'}>
                <div class={'recent'}>
                    <h2>Recent Pages</h2>
                    <ul>
                        {/* The placeholder is display-only; it is never stored as a record */}
                        <For
                            each={toolHistory.history()}
                            keyed={(tool) => tool.path}
                            fallback={<li class={'empty'}>No History</li>}
                        >
                            {(tool) => (
                                <li>
                                    <a href={tool().path}>{tool().name}</a>
                                </li>
                            )}
                        </For>
                    </ul>
                </div>
            </aside>
        </nav>
    );
}
