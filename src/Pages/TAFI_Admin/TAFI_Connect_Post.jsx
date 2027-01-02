import { useEffect, useState } from 'react'
import { Image, MessageCircle, Search, Trash2 } from 'lucide-react'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
  deleteTafiAdminEmployeeFeedPost,
  getTafiAdminEmployeeFeedPostImage,
  listTafiAdminEmployeeFeedPosts
} from '../../lib/supabase'

const pageSize = 50
const reactionLabels = {
  like: '👍',
  love: '❤️',
  care: '🤗',
  haha: '😂',
  wow: '😮',
  sad: '😢',
  angry: '😡'
}

const formatPostDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Unknown date'
    : new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

const getErrorMessage = (error) => error?.message || 'An unexpected error occurred.'

export default function TafiConnectPost({ sessionToken }) {
  const confirm = useConfirm()
  const [posts, setPosts] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [isDeleting, setIsDeleting] = useState('')
  const [imageLoadingId, setImageLoadingId] = useState('')
  const [imagePreview, setImagePreview] = useState(null)
  const [nextOffset, setNextOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isCurrent = true

    const loadPosts = async () => {
      setIsLoading(true)
      setLoadError('')
      setPosts([])
      setImagePreview(null)
      setNextOffset(0)
      setHasMore(false)

      if (!sessionToken) {
        setLoadError('Your TAFI Admin session is missing. Sign in again to moderate posts.')
        setIsLoading(false)
        return
      }

      try {
        const { data, error } = await listTafiAdminEmployeeFeedPosts(sessionToken, 0, pageSize)
        if (error) throw error
        if (!Array.isArray(data)) throw new Error('The employee posts service returned invalid data.')
        if (isCurrent) {
          setPosts(data)
          setNextOffset(data.length)
          setHasMore(data.length === pageSize)
        }
      } catch (error) {
        if (isCurrent) setLoadError(getErrorMessage(error))
      } finally {
        if (isCurrent) setIsLoading(false)
      }
    }

    loadPosts()
    return () => {
      isCurrent = false
    }
  }, [sessionToken])

  const normalizedSearch = searchTerm.trim().toLocaleLowerCase()
  const filteredPosts = posts.filter((post) => [
    post.author_name,
    post.employee_code,
    post.branch_name,
    post.post_text
  ].some((value) => String(value ?? '').toLocaleLowerCase().includes(normalizedSearch)))

  const loadMore = async () => {
    if (isLoadingMore || !hasMore) return
    setIsLoadingMore(true)
    setLoadError('')
    try {
      const { data, error } = await listTafiAdminEmployeeFeedPosts(
        sessionToken,
        nextOffset,
        pageSize
      )
      if (error) throw error
      if (!Array.isArray(data)) throw new Error('The employee posts service returned invalid data.')
      setPosts((currentPosts) => [...currentPosts, ...data])
      setNextOffset((currentOffset) => currentOffset + data.length)
      setHasMore(data.length === pageSize)
    } catch (error) {
      setLoadError(getErrorMessage(error))
    } finally {
      setIsLoadingMore(false)
    }
  }

  const toggleImagePreview = async (post) => {
    if (imagePreview?.postId === post.post_id) {
      setImagePreview(null)
      return
    }

    setImageLoadingId(post.post_id)
    setActionError('')
    try {
      const { data, error } = await getTafiAdminEmployeeFeedPostImage(
        sessionToken,
        post.post_id
      )
      if (error) throw error
      const image = Array.isArray(data) ? data[0] : null
      if (!image?.image_base64 || !image.content_type) {
        throw new Error('The post image could not be found.')
      }
      setImagePreview({
        postId: post.post_id,
        src: `data:${image.content_type};base64,${image.image_base64}`
      })
    } catch (error) {
      setActionError(getErrorMessage(error))
    } finally {
      setImageLoadingId('')
    }
  }

  const deletePost = async (post) => {
    const confirmed = await confirm({
      title: 'Delete this employee post?',
      message: 'This permanently deletes the post, its photo, comments, and reactions.',
      confirmLabel: 'Delete post'
    })
    if (!confirmed) return

    setIsDeleting(post.post_id)
    setActionError('')
    setMessage('')
    try {
      const { data, error } = await deleteTafiAdminEmployeeFeedPost(
        sessionToken,
        post.post_id
      )
      if (error) throw error
      if (data !== true) throw new Error('The post was not deleted.')
      setPosts((currentPosts) => currentPosts.filter((currentPost) => (
        currentPost.post_id !== post.post_id
      )))
      setNextOffset((currentOffset) => Math.max(0, currentOffset - 1))
      if (imagePreview?.postId === post.post_id) setImagePreview(null)
      setMessage('Employee post deleted.')
    } catch (error) {
      setActionError(getErrorMessage(error))
    } finally {
      setIsDeleting('')
    }
  }

  return (
    <section className="employee-info-shell" aria-labelledby="tafi-connect-post-title">
      <header className="employee-info-header">
        <div>
          <p className="employee-info-eyebrow">TAFI Connect</p>
          <h3 id="tafi-connect-post-title">Employee Posts</h3>
          <p className="employee-info-description">
            Review employee posts and remove content when needed. Deleting a post also removes its photo, comments, and reactions.
          </p>
        </div>
      </header>

      {loadError && (
        <p className="payroll-contribution-message error" role="alert">
          Could not load employee posts: {loadError}
        </p>
      )}
      {actionError && (
        <p className="payroll-contribution-message error" role="alert">
          Action failed: {actionError}
        </p>
      )}
      {message && <p className="payroll-contribution-message" role="status">{message}</p>}

      <label className="tafi-connect-account-search">
        <Search size={17} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search employee posts"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Search post text, employee, ID, or branch"
        />
      </label>

      {isLoading ? (
        <p className="payroll-contribution-message" role="status">Loading employee posts…</p>
      ) : filteredPosts.length > 0 ? (
        <div className="tafi-connect-post-list">
          {filteredPosts.map((post) => {
            const reactionSummary = Object.entries(post.reaction_counts ?? {})
              .filter(([, count]) => Number(count) > 0)
              .map(([reaction, count]) => `${reactionLabels[reaction] ?? ''} ${count}`)
              .join(' · ')

            return (
              <article className="employee-detail-panel" key={post.post_id}>
                <div className="employee-detail-panel-heading">
                  <div>
                    <h4>{post.author_name} · {post.branch_name}</h4>
                    <p>
                      {post.employee_code} · {formatPostDate(post.created_at)}
                    </p>
                  </div>
                  <button data-write
                    type="button"
                    className="payroll-xlsx-cancel-button"
                    disabled={Boolean(isDeleting)}
                    onClick={() => deletePost(post)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    {isDeleting === post.post_id ? 'Deleting…' : 'Delete post'}
                  </button>
                </div>

                {post.post_text ? (
                  <p className="tafi-connect-post-text">{post.post_text}</p>
                ) : (
                  <p className="employee-info-description">Photo post</p>
                )}

                {post.has_image && (
                  <div className="tafi-connect-post-image-actions">
                    <button
                      type="button"
                      className="report-download-button"
                      disabled={Boolean(imageLoadingId)}
                      onClick={() => toggleImagePreview(post)}
                    >
                      <Image size={16} aria-hidden="true" />
                      {imageLoadingId === post.post_id
                        ? 'Loading photo…'
                        : imagePreview?.postId === post.post_id
                          ? 'Hide photo'
                          : 'View photo'}
                    </button>
                    {imagePreview?.postId === post.post_id && (
                      <img
                        className="tafi-connect-post-image-preview"
                        src={imagePreview.src}
                        alt={`Photo posted by ${post.author_name}`}
                      />
                    )}
                  </div>
                )}

                <div className="tafi-connect-post-engagement">
                  <span>{reactionSummary || 'No reactions'}</span>
                  <span>
                    <MessageCircle size={15} aria-hidden="true" />
                    {post.comment_count} {post.comment_count === 1 ? 'comment' : 'comments'}
                  </span>
                </div>
              </article>
            )
          })}
        </div>
      ) : posts.length === 0 && loadError ? null : (
        <p className="employee-empty-state">
          {posts.length === 0 ? 'There are no employee posts yet.' : 'No posts match your search.'}
        </p>
      )}

      {!isLoading && hasMore && (
        <div className="tafi-connect-post-load-more">
          <button
            type="button"
            className="report-download-button"
            disabled={isLoadingMore}
            onClick={loadMore}
          >
            {isLoadingMore ? 'Loading…' : 'Load more posts'}
          </button>
        </div>
      )}
    </section>
  )
}