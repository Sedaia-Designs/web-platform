export default function PlaceholderSection() {
    const path = location.pathname;

    return (
        <section>
            <h1>{path} is still under construction</h1>
            <p></p>
        </section>
    );
}
