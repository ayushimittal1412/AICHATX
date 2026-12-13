import { useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { UserContext } from '../context/user.context'
import axios from '../config/axios'

const UserAuth = ({ children }) => {

    const { user, setUser } = useContext(UserContext)
    const [ loading, setLoading ] = useState(true)
    const token = localStorage.getItem('token')
    const navigate = useNavigate()




    useEffect(() => {
        let active = true;
        if (!token) {
            setLoading(false);
            navigate('/login', { replace: true });
            return;
        }
        if (user) {
            setLoading(false);
            return;
        }
        axios.get('/users/profile')
            .then(res => {
                setUser(res.data.user);
                if (active) setLoading(false);
            })
            .catch(() => {
                localStorage.removeItem('token');
                if (active) {
                    setLoading(false);
                    navigate('/login', { replace: true });
                }
            });
        return () => { active = false; };
    }, [navigate, setUser, token, user])

    if (loading) {
        return <div>Loading...</div>
    }


    return (
        <>
            {children}</>
    )
}

export default UserAuth