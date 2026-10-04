import SubRouter from '~/components/sections/shared/subrouter';
import users from '~/data/users.json';
import { paths } from '~/router';

interface UsersSubRouterProps {
    onClose: () => void;
}

export default function UsersSubRouter(props: UsersSubRouterProps) {
    return (
        <SubRouter
            onClose={() => props.onClose()}
            baseRoute={paths.users()}
            routes={Object.fromEntries(
                Object.entries(users).map(([id, user]) => [
                    user.name,
                    {
                        href: `/${id}`,
                        previewPane: (
                            <div>
                                <h3>{user.name}</h3>
                                <p>{user.title}</p>
                            </div>
                        ),
                    },
                ]),
            )}
        >
            Users
        </SubRouter>
    );
}
