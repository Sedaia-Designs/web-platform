export default function NavShelf(props: { isOpen: boolean }) {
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
                        <li>Recent Item 1</li>
                    </ul>
                </div>
            </aside>
        </nav>
    );
};
