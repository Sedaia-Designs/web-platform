import { Title } from '@solidjs/meta';

export default function RenderHome() {
    return (
        <main>
            <Title>Render Management</Title>

            <article>
                <div class={'render-list'}>
                </div>
            </article>
        </main>
    );
}

function RenderListItem(render: object) {
    function updateRender() {
        window.alert('Submitting request');
    }
    return (
        <div class={'render-item'} data-expanded={false}>
            <div class={'line-display'}>
                <img
                    src={
                        '/creations/2025/renders/frozen-phoenix/thumbnail.webp'
                    }
                    alt={'Frozen Phoenix'}
                />
                <span>Frozen Phoenix</span>
            </div>
            <div class={'expanded-item'}>
                <form onSubmit={updateRender()}>
                    <input type={'text'} value={''} />

                    <input type={'submit'} value={'Submit'} />
                </form>
            </div>
        </div>
    );
}