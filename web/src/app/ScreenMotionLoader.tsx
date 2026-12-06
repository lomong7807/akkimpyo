import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { loadedScreenMotion, loadScreenMotion } from './screenMotionCode'

/**
 * 화면 전환(ScreenMotion, #771)을 첫 그림 뒤에 받아 그린다(#806). 첫 그림에는 필요 없고 첫 이동부터 필요해 첫 화면 JS 밖의 조각이다.
 * 받아 그리기 전에는 <html data-screen-motion-ready>가 없다. 그동안 앱은 전환을 열지 않고(canMoveScreen) 라우터가 뒤로 가기에 연
 * 전환도 뿌리를 찍지 않아(styles/screenMotion.css) 화면이 바로 바뀌고 누름이 막히지 않는다.
 * 받지 못하면 다음 이동(주소가 바뀜) 때 다시 받는다.
 */
export default function ScreenMotionLoader() {
  const { key } = useLocation()
  const [code, setCode] = useState(loadedScreenMotion)
  useEffect(() => {
    if (code) return
    let current = true
    loadScreenMotion().then(
      (arrived) => current && setCode(arrived),
      () => {},
    )
    return () => {
      current = false
    }
  }, [code, key])
  const ScreenMotion = code?.default
  return ScreenMotion ? <ScreenMotion /> : null
}
